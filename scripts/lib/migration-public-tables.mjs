// Inspect static, schema-qualified DDL. Quoted names keep their PostgreSQL case.
// Comments, literal strings and dollar-quoted function bodies cannot supply evidence.
function* statements(source) {
  const token = /--[^\r\n]*|\/\*|\$(?:[a-z_]\w*)?\$|e'(?:''|\\[\s\S]|[^'\\])*'|'(?:''|[^'])*'|"(?:[^"]|"")*"|[a-z_][\w$]*|\S/gi;
  let words = [];
  let match;
  while ((match = token.exec(source))) {
    const value = match[0];
    if (value.startsWith("--")) continue;
    if (value === "/*") {
      const marker = /\/\*|\*\//g;
      marker.lastIndex = token.lastIndex;
      let depth = 1;
      while (depth) {
        const next = marker.exec(source);
        if (!next) throw new Error("Unterminated SQL block comment.");
        depth += next[0] === "/*" ? 1 : -1;
      }
      token.lastIndex = marker.lastIndex;
    } else if (value.startsWith("$") && value.length > 1) {
      const end = source.indexOf(value, token.lastIndex);
      if (end < 0) throw new Error("Unterminated dollar-quoted SQL body.");
      token.lastIndex = end + value.length;
      words.push("?");
    } else if (value === ";") {
      if (words.length) yield words;
      words = [];
    } else {
      words.push(value.startsWith('"') ? value : value.toLowerCase());
    }
  }
  if (words.length) yield words;
}

function name(token = "") {
  return token.startsWith('"') ? token.slice(1, -1).replaceAll('""', '"') : token;
}

function tableName(words, index) {
  return name(words[index]) === "public" && words[index + 1] === "." ? name(words[index + 2]) : "";
}

function tableDefinition(words, start) {
  const columns = new Set();
  let primaryKey = [];
  let depth = 0;
  for (let i = start; i < words.length; i++) {
    if (depth === 1 && (words[i - 1] === "," || i === start + 1)) {
      const first = words[i] === "constraint" ? i + 2 : i;
      if (words[first] === "primary" && words[first + 1] === "key" && words[first + 2] === "(") {
        const end = words.indexOf(")", first + 3);
        primaryKey = words.slice(first + 3, end).filter(word => word !== ",").map(name);
      } else if (!["constraint", "check", "foreign", "unique", "exclude", "like"].includes(words[i])) {
        columns.add(name(words[i]));
      }
    }
    if (words[i] === "(" || words[i] === "[") depth++;
    if (words[i] === ")" || words[i] === "]") depth--;
    if (!depth) break;
  }
  return { columns, primaryKey };
}

function recordRevokes(words, tables) {
  let index = words[2] === "privileges" ? 3 : 2;
  if (words[index++] !== "on") return;
  if (words[index] === "table") index++;
  const from = words.indexOf("from", index);
  if (from < 0) return;
  const roles = [];
  for (let i = from + 1; i < words.length; i += 2) {
    roles.push(name(words[i]));
    if (words[i + 1] !== ",") break;
  }
  // Only evidence from a table list counts. Never treat function arguments as tables.
  for (let i = index; i < from; i += 4) {
    if (words[i + 1] !== "." || (i + 3 !== from && words[i + 3] !== ",")) return;
  }
  for (; index < from; index += 4) {
    const table = tables.get(tableName(words, index));
    if (table) roles.forEach(role => table.revokedRoles.add(role));
  }
}

export function migrationPublicTables(source) {
  const tables = new Map();
  for (const words of statements(source)) {
    const [command, kind] = words;
    if (command === "create") {
      let index = kind === "unlogged" ? 2 : 1;
      if (words[index++] !== "table") continue;
      if (words[index] === "if") index += 3;
      const table = tableName(words, index);
      if (!table) continue;
      tables.set(table, {
        name: table,
        ...tableDefinition(words, index + 3),
        rlsEnabled: false,
        revokedRoles: new Set(),
      });
    } else if (command === "alter" && kind === "table") {
      let index = words[2] === "if" ? 4 : 2;
      if (words[index] === "only") index++;
      const table = tables.get(tableName(words, index));
      const action = words.slice(index + 3).join(" ");
      if (table && action === "enable row level security") table.rlsEnabled = true;
      if (table && action === "disable row level security") table.rlsEnabled = false;
    } else if (command === "revoke" && kind === "all") {
      recordRevokes(words, tables);
    }
  }
  return [...tables.values()];
}

export function migrationAccessIssues(table) {
  const issues = [];
  if (!table.rlsEnabled) issues.push("must enable row level security in the same migration.");
  if (!table.revokedRoles.has("anon") || !table.revokedRoles.has("authenticated")) {
    issues.push("must revoke default anon/authenticated access in the same migration.");
  }
  return issues;
}

export function migrationTenantIssues(table, { tenantRootTables, teamRootTables, organizationScopedEntityTables }) {
  const { name, columns, primaryKey } = table;
  if (tenantRootTables.has(name)) return [];
  const issues = [];
  if (!columns.has("organization_id")) {
    issues.push("must include organization_id or be explicitly approved as a tenant root table.");
  }
  // Server-only Sessions receipts identify a write within organization state by actor and operation.
  if (name === "session_save_receipts" || name === "session_save_effects") {
    const key = ["organization_id", "state_key", "actor_id", "operation_id"];
    if (primaryKey.length !== key.length || key.some((column, i) => !columns.has(column) || primaryKey[i] !== column)) {
      issues.push("must preserve the organization, state, actor and operation primary key.");
    }
    return issues;
  }
  const teamScoped = /team|message|schedule|medical|presence|session|roster/i.test(name);
  const playerScoped = /player/i.test(name) && !organizationScopedEntityTables.has(name) && !columns.has("roster_membership_id");
  if ((teamScoped || playerScoped) && !teamRootTables.has(name) && !columns.has("team_id")) {
    issues.push("should include team_id for team-scoped tenant isolation.");
  }
  return issues;
}
