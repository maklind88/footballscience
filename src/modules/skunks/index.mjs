import { view } from "./view.mjs";

const open = x => !["done","cancelled"].includes(x.state);
const stamp = items => items.map(x => x.id + "/" + x.revision).join("|");
export function mount({ root, actorId, teamId, getAuthToken, isCurrent, signal }) {
  const vm = { actorId, items: [], id: "", mode: "show", draft: {}, staff: [], blocks: [], asAnalyst: false };
  let busy = false, reading = false, generation = 0, videoURL, offline = false;
  root.innerHTML = '<section class="sk-app"><div class="sk-panel" aria-busy="true">Hämtar uppdrag…</div><div role="alert" hidden></div></section>';
  const panel = root.querySelector(".sk-panel");
  const alert = root.querySelector('[role="alert"]');
  const item = () => vm.items.find(x => x.id === vm.id);
  function clearVideo() {
    if (videoURL) URL.revokeObjectURL(videoURL);
    videoURL = null;
  }
  function draw() {
    if (!isCurrent()) return;
    clearVideo();
    panel.innerHTML = view(vm);
    panel.setAttribute("aria-busy", "false");
  }
  function warn(message, retry = false) {
    alert.textContent = message;
    alert.hidden = !message;
    if (retry) {
      const button = document.createElement("button");
      button.textContent = "Hämta igen";
      button.dataset.do = "refresh";
      alert.append(button);
    }
  }
  async function request(params = {}, body) {
    const token = await getAuthToken();
    if (!token || !isCurrent()) throw new Error("Logga in igen.");
    const url = "/api/skunks?" + new URLSearchParams({ teamId, actorId, ...params });
    const response = await fetch(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]), cache: "no-store", redirect: "error",
      headers: { Authorization: "Bearer " + token, ...(body ? { "Content-Type": "application/json" } : {}) },
      method: body ? "POST" : "GET", body: body && JSON.stringify(body),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.ok) throw Object.assign(new Error(data?.reason || "Kunde inte hämta uppdraget."), { status: response.status });
    return data;
  }
  function failure(error) {
    if (!isCurrent()) return;
    if ([401,403].includes(error.status)) {
      clearVideo();
      vm.items = [];
      panel.textContent = "Skunks är inte tillgängligt.";
    }
    warn(error.status ? error.message : "Kunde inte visa senaste resultatet. Hämta igen innan du fortsätter.", true);
  }
  async function refresh(force = false) {
    if (!isCurrent() || busy || reading || (!force && (document.hidden || vm.mode !== "show"))) return;
    reading = true;
    const version = generation;
    try {
      const data = await request();
      if (!isCurrent() || generation !== version) return;
      const items = data.items.sort((a,b) => Number(open(b))-Number(open(a)));
      const selected = items.find(x => x.id === vm.id);
      const changed = force || stamp(items) !== stamp(vm.items) || vm.canAssign !== data.canAssign;
      if (offline || force) warn("");
      offline = false;
      if (!changed) return;
      if (!selected || force) {
        vm.mode = "show";
        vm.draft = {};
        if (!selected) {
          vm.id = items[0]?.id || "";
          vm.asAnalyst = false;
        }
      }
      const stable = selected && selected.revision === item()?.revision;
      Object.assign(vm, { items, canAssign: data.canAssign, today: data.today });
      // A different assignment arriving must not interrupt reviewing a local video or typing a note.
      if (!force && stable && (videoURL || panel.querySelector("textarea:focus"))) {
        const picker = panel.querySelector('[name="pick"]');
        if (picker) {
          const fragment = document.createElement("template");
          fragment.innerHTML = view(vm);
          picker.replaceWith(fragment.content.querySelector('[name="pick"]') || "");
        } else draw();
      } else draw();
    } catch (error) {
      if (generation === version) {
        offline = true;
        failure(error);
      }
    } finally { reading = false; }
  }
  async function setup(mode, test = false, fields) {
    const old = item();
    const base = mode === "follow" ? { ...old, question: "", time: "", date: vm.today } : {
      analystId: test ? actorId : "", date: vm.today,
      ...(test ? { exercise: "Build With GK", question: "Spelar vi förbi första pressen via sexan?",
        criterion: "Vid varje uppspel: ja om vi når sexan bakom första pressen." } : {}),
    };
    const draft = fields || { ...base, uid: crypto.randomUUID() };
    const data = await request({ setup: "1", date: draft.date });
    if (!isCurrent()) return;
    const block = !test && mode === "create" && data.blocks[0];
    if (block) Object.assign(draft, { exercise: block.title, time: block.time, block: "0" });
    else draft.block = "";
    Object.assign(vm, { mode, blocks: data.blocks, staff: data.staff, draft });
    draw();
  }
  async function write(command) {
    const before = item();
    const { item: saved } = await request({}, command.type === "create" ? command :
      { ...command, id: before.id, revision: before.revision });
    if (!isCurrent()) return;
    if (["create","follow"].includes(command.type)) vm.asAnalyst = true;
    if (command.type === "send") vm.asAnalyst = false;
    vm.items = [saved, ...vm.items.filter(x => x.id !== saved.id)];
    vm.id = saved.id;
    vm.mode = "show";
    const writingNote = panel.querySelector('details[open] textarea[name="note"]') && command.type !== "note";
    vm.draft = writingNote ? { note: vm.draft.note } : {};
    draw();
    if (writingNote) panel.querySelector('textarea[name="note"]').closest("details").open = true;
  }
  async function run(action) {
    if (busy || !isCurrent()) return;
    generation++;
    busy = true;
    warn("");
    panel.setAttribute("aria-busy", "true");
    panel.inert = true;
    let reload = false;
    try { await action(); }
    catch (error) {
      reload = error.status === 409;
      failure(error);
    } finally {
      busy = false;
      panel.inert = false;
      panel.setAttribute("aria-busy","false");
      if (reload) {
        await refresh(true);
        if (isCurrent()) warn("En annan enhet har sparat. Kontrollera resultatet innan du fortsätter.");
      }
    }
  }
  function review(action) {
    const video = panel.querySelector("video");
    const offset = panel.querySelector('[name="offset"]').value;
    if (!/^\d{1,2}:[0-5]\d:[0-5]\d$/.test(offset)) return warn("Ange videotid som 00:00:00.");
    const at = offset.split(":").reduce((n,v) => n*60 + Number(v), 0) + Number(action.dataset.at);
    if (!video.duration || at >= video.duration) return warn("Markeringen ligger utanför videon. Kontrollera starttiden.");
    warn("");
    video.currentTime = Math.max(0, at - 5);
    video.scrollIntoView({ block: "nearest" });
    video.play().catch(() => warn("Videon kunde inte spelas upp."));
  }
  root.addEventListener("click", event => {
    const button = event.target.closest("[data-do]");
    if (!button || busy || !isCurrent()) return;
    const type = button.dataset.do;
    if (type === "refresh") return refresh(true);
    if (type === "seek") return review(button);
    if (type === "cancel" && !confirm("Avbryt uppdraget för er båda?")) return;
    run(async () => {
      if (["test","new"].includes(type)) return setup("create", type === "test");
      if (type === "follow") return setup(type);
      if (["coach","analyst"].includes(type)) vm.asAnalyst = type === "analyst";
      else if (type === "finish") vm.mode = "finish";
      else if (type === "back") vm.mode = "show";
      else if (["yes","no"].includes(type)) return write({ type: "count", yes: type === "yes" });
      else return write({ type });
      vm.draft = {};
      draw();
    });
  }, { signal });
  root.addEventListener("input", event => {
    if (event.target.name === "note") vm.draft.note = event.target.value;
  }, { signal });
  root.addEventListener("change", event => {
    const { name, value, form, files } = event.target;
    if (!isCurrent() || busy) return;
    if (name === "video" && files?.length) {
      clearVideo();
      const video = panel.querySelector("video");
      video.src = videoURL = URL.createObjectURL(files[0]);
      video.onerror = () => warn("Videoformatet stöds inte.");
      panel.querySelector("[data-review]").hidden = false;
      panel.querySelectorAll('[data-do="seek"]').forEach(b => { b.hidden = false; });
    }
    if (name === "pick") {
      generation++;
      Object.assign(vm, { id: value, asAnalyst: false, draft: {} });
      warn("");
      draw();
    }
    if (name === "analystId") form.querySelector('[type="submit"]').textContent =
      value === actorId ? "Starta privat test" : "Skicka uppdrag";
    if (name === "block") {
      const block = vm.blocks[value];
      form.elements.exercise.closest("label").hidden = Boolean(block);
      form.elements.exercise.value = block?.title || "";
      form.elements.time.value = block?.time || "";
    }
    if (name === "date" && value) {
      const fields = { ...vm.draft, ...Object.fromEntries(new FormData(form)) };
      if (fields.block) Object.assign(fields, { exercise: "", block: "", time: "" });
      run(() => setup(vm.mode, false, fields).catch(error => {
        form.elements.date.value = vm.draft.date;
        throw error;
      }));
    }
  }, { signal });
  root.addEventListener("submit", event => {
    event.preventDefault();
    const type = event.target.dataset.task;
    const fields = Object.fromEntries(new FormData(event.target));
    run(() => write({ type, ...fields, uid: vm.draft.uid }));
  }, { signal });
  const timer = setInterval(() => refresh(), 6000);
  document.addEventListener("visibilitychange", () => refresh(), { signal });
  refresh(true);
  return () => { clearInterval(timer); clearVideo(); };
}
