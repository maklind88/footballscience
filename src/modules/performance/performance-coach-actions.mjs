const states = ["Open", "In progress", "Done"];
const pattern = /^\[(Open|In progress|Done) · (Performance lead|Head coach|Assistant coach) · (\d{4}-\d\d-\d\d)\] (.+)$/;

// Versioned briefings stay readable in older clients. Parse only the suffix.
export function readActions(text) {
  const lines = text.split("\n");
  const tasks = [];
  while (lines.length) {
    const match = pattern.exec(lines.at(-1));
    if (!match) break;
    const [,status,owner,due,title] = match;
    tasks.unshift({status,owner,due,title});
    lines.pop();
  }
  return {message:lines.join("\n"),tasks};
}

export function actionMessage({message,tasks=[]}) {
  return [message.trim(),...tasks.map(({status,owner,due,title})=>
    `[${status} · ${owner} · ${due}] ${title.trim()}`)].filter(Boolean).join("\n");
}

export function showBriefing(text,escape) {
  const {message,tasks} = readActions(text);
  return `${message?`<p>${escape(message)}</p>`:""}${tasks.map(t=>`<div class="pr-assigned">
    <strong>${escape(t.title)}</strong><small>${escape(t.status)} · ${escape(t.owner)} · ${escape(t.due)}</small></div>`).join("")}`;
}

export function editActions(draft,leads,escape) {
  const select = (name,value,list,label)=>`<select aria-label="${label}" data-field="${name}">
    ${list.map(item=>`<option ${item===value?"selected":""}>${item}</option>`).join("")}</select>`;
  return `${draft.tasks.map((task,i)=>`<fieldset class="pr-task" data-index="${i}"><legend>Follow-up ${i+1}</legend>
    <input type="text" maxlength="300" placeholder="Action and update" aria-label="Action and update" data-field="title" value="${escape(task.title)}">
    ${select("status",task.status,states,"Action status")}
    ${select("owner",task.owner,[...leads.values()],"Assigned to")}
    <input type="date" data-field="due" aria-label="Due date" value="${escape(task.due)}">
    <button type="button" class="pr-link" data-meeting="remove">Remove</button>
  </fieldset>`).join("")}
  <div>${draft.tasks.length<5?'<button type="button" class="pr-link" data-meeting="add">Add follow-up</button>':""}
  <small data-count role="status">${actionMessage(draft).length} / 400</small></div>`;
}
