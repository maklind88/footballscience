import { view, shell, tabs, sectionOf } from "./view.mjs";
import { applyPlan, setExercise, updateObservation } from "./plan-fields.mjs";

const open = x => !["done","cancelled"].includes(x.state);
const stamp = items => items.map(x => x.id + "/" + x.revision).join("|");
export function mount({ root, actorId, teamId, getAuthToken, isCurrent, signal }) {
  const vm = { actorId, tab: "assignments", items: [], id: "", mode: "show", draft: {}, staff: [], asAnalyst: false };
  let busy = false, reading = false, generation = 0, videoURL, offline = false;
  root.innerHTML = shell();
  const nav = root.querySelector(".sk-tabs");
  const panel = root.querySelector(".sk-panel");
  const alert = root.querySelector('.sk-app [role="alert"]');
  const item = () => vm.items.find(x => x.id === vm.id);
  function clearVideo() {
    if (videoURL) URL.revokeObjectURL(videoURL);
    videoURL = null;
  }
  function draw() {
    if (!isCurrent()) return;
    clearVideo();
    const navigation = tabs(vm);
    if (nav.innerHTML !== navigation) nav.innerHTML = navigation;
    panel.innerHTML = view(vm);
    panel.setAttribute("aria-busy", "false");
  }
  function warn(message, retry = false) {
    alert.textContent = message;
    alert.hidden = !message;
    if (retry) {
      const button = document.createElement("button");
      button.textContent = "Reload";
      button.dataset.do = "refresh";
      alert.append(button);
    }
  }
  async function request(params = {}, body) {
    const token = await getAuthToken();
    if (!token || !isCurrent()) throw new Error("Sign in again.");
    const url = "/api/skunks?" + new URLSearchParams({ teamId, actorId, ...params });
    const response = await fetch(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]), cache: "no-store", redirect: "error",
      headers: { Authorization: "Bearer " + token, ...(body ? { "Content-Type": "application/json" } : {}) },
      method: body ? "POST" : "GET", body: body && JSON.stringify(body),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.ok) throw Object.assign(new Error(data?.reason || "Could not load the assignment."), { status: response.status });
    return data;
  }
  function failure(error) {
    if (!isCurrent()) return;
    if ([401,403].includes(error.status)) {
      clearVideo();
      vm.items = [];
      nav.replaceChildren();
      panel.textContent = "Skunk Room is unavailable.";
    }
    warn(error.status ? error.message : "Could not confirm the latest result. Reload before continuing.", true);
  }
  async function refresh(force = false) {
    const idleEditor = vm.mode === "create" && !vm.id && vm.tab === "assignments";
    if (!isCurrent() || busy || reading || (!force && (document.hidden || (vm.mode !== "show" && !idleEditor)))) return;
    reading = true;
    const version = generation;
    try {
      const data = await request();
      if (!isCurrent() || generation !== version) return;
      const items = data.items.sort((a,b) => Number(open(b))-Number(open(a)));
      if (!force && idleEditor && (panel.querySelector("form[data-changed], form :focus") ||
        !items.some(x => sectionOf(x) === vm.tab))) return;
      const selected = items.find(x => x.id === vm.id);
      const changed = force || stamp(items) !== stamp(vm.items) || vm.canAssign !== data.canAssign;
      if (offline || force) warn("");
      offline = false;
      if (!changed) return;
      const initial = vm.canAssign === undefined;
      if (!selected || force) {
        vm.mode = "show";
        vm.draft = {};
        if (!selected) {
          vm.id = vm.tab === "history" ? "" : items.find(x => sectionOf(x) === vm.tab)?.id || "";
          vm.asAnalyst = false;
        }
      }
      const stable = selected && selected.revision === item()?.revision;
      Object.assign(vm, { items, canAssign: data.canAssign, privateOnly: data.privateOnly === true, today: data.today });
      if (initial && !vm.id && vm.canAssign) {
        draw();
        return await setup("create", false, null, version);
      }
      if (selected && !open(selected)) vm.tab = "history";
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
  async function setup(mode, test = vm.tab === "practice", fields, version = generation) {
    const old = item();
    const base = mode === "follow" ? { exercise: old.exercise, criterion: old.criterion, date: vm.today,
      edited: { criterion: Boolean(old.criterion) } } : {
      analystId: test ? actorId : "", date: vm.today,
      ...(test ? { exercise: "Build With GK", question: "Can we play through the first press using our No. 6?",
        criterion: "Count a yes when our No. 6 receives beyond the first line of pressure." } : {}),
    };
    const draft = fields || { ...base, uid: crypto.randomUUID() };
    const demo = test && mode === "create";
    const plan = demo ? { blocks: [], staff: [] } : await request({ setup: "1", ...(fields ? { date: draft.date } : {}) });
    if (!isCurrent() || version !== generation) return;
    if (!demo) applyPlan(draft, plan, mode === "follow");
    Object.assign(vm, { mode, plan, staff: plan.staff, draft });
    draw();
  }
  function changeDay(value) {
    const form = panel.querySelector("form");
    const draft = { ...vm.draft, ...Object.fromEntries(new FormData(form)), date: value };
    if (!value) {
      const plan = { days: vm.plan.days, blocks: [] };
      applyPlan(draft, plan, vm.mode === "follow");
      Object.assign(vm, { plan, draft });
      draw();
      panel.querySelector('[name="date"]').focus();
      panel.querySelector("form").dataset.changed = "true";
      return;
    }
    run(async () => {
      try {
        await setup(vm.mode, vm.tab === "practice", draft);
        if (isCurrent()) panel.querySelector("form").dataset.changed = "true";
      } catch (error) {
        form.elements.date.value = vm.draft.date;
        if (form.elements.trainingDay) form.elements.trainingDay.value = vm.draft.manual ? "" : vm.draft.date;
        throw error;
      }
    });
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
    vm.tab = sectionOf(saved);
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
        if (isCurrent()) warn("Another device saved a change. Check the result before continuing.");
      }
    }
  }
  function review(action) {
    const video = panel.querySelector("video");
    const offset = panel.querySelector('[name="offset"]').value;
    if (!/^\d{1,2}:[0-5]\d:[0-5]\d$/.test(offset)) return warn("Enter a video time as hh:mm:ss.");
    const at = offset.split(":").reduce((n,v) => n*60 + Number(v), 0) + Number(action.dataset.at);
    if (!video.duration || at >= video.duration) return warn("This marker is outside the video. Check the start time.");
    warn("");
    video.currentTime = Math.max(0, at - 5);
    video.scrollIntoView({ block: "nearest" });
    video.play().catch(() => warn("Could not play this video."));
  }
  root.addEventListener("click", event => {
    const button = event.target.closest("[data-do]");
    if (!button || (!panel.contains(button) && !nav.contains(button)) || busy || !isCurrent()) return;
    const type = button.dataset.do;
    if (type === "tab" && button.dataset.tab === vm.tab && vm.tab !== "history" && vm.mode === "show") return;
    if (type === "tab" && panel.querySelector("form[data-changed]") && !confirm("Discard your unsaved changes?")) return;
    if (type === "refresh") return refresh(true);
    if (type === "suggest") return updateObservation(vm, button.form, button.dataset.field, true);
    if (type === "planned") return changeDay(button.dataset.date);
    if (type === "seek") return review(button);
    if (type === "cancel" && !confirm("Cancel this assignment?")) return;
    run(async () => {
      if (type === "tab") {
        const tab = button.dataset.tab;
        const next = tab === "history" ? null : vm.items.find(x => sectionOf(x) === tab);
        Object.assign(vm, { tab, id: next?.id || "", mode: "show", asAnalyst: false, draft: {} });
        draw();
        if (tab !== "history" && !next && vm.canAssign) await setup("create");
        return;
      }
      if (type === "open") {
        vm.id = button.dataset.id;
        vm.asAnalyst = false;
        draw();
        return;
      }
      if (type === "new") return setup("create");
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
    if (event.target.form) event.target.form.dataset.changed = "true";
    const { name, form } = event.target;
    if (["question", "criterion"].includes(name) || (name === "exercise" && form?.elements.principle)) {
      updateObservation(vm, form, name);
    }
    if (event.target.name === "note") vm.draft.note = event.target.value;
  }, { signal });
  root.addEventListener("change", event => {
    const { name, value, form, files } = event.target;
    if (!isCurrent() || busy) return;
    if (name === "video" && files?.length) {
      clearVideo();
      const video = panel.querySelector("video");
      video.src = videoURL = URL.createObjectURL(files[0]);
      video.onerror = () => warn("This video format is not supported.");
      panel.querySelector("[data-review]").hidden = false;
      panel.querySelectorAll('[data-do="seek"]').forEach(b => { b.hidden = false; });
    }
    if (name === "pick") {
      generation++;
      Object.assign(vm, { id: value, asAnalyst: false, draft: {} });
      warn("");
      draw();
    }
    if (name === "block") {
      Object.assign(vm.draft, Object.fromEntries(new FormData(form)));
      setExercise(vm.draft, vm.plan, value);
      draw();
      panel.querySelector("form").dataset.changed = "true";
      panel.querySelector('[name="block"]:checked').focus({ preventScroll: true });
    }
    if (name === "principle") updateObservation(vm, form, name);
    if (name === "trainingDay" || (name === "date" && value)) changeDay(value);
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
