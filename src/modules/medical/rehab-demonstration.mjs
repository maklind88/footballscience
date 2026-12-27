import { mountMedicalExerciseVideo, stopMedicalExerciseVideos } from "./medical-exercise-video-controller.mjs";
import { defaultEscapeHtml as escape } from "../../core/default-escape-html.mjs";

const videoPattern = /^[\w-]{11}$/;
export function youtubeId(link) {
  try {
    const url = new URL(link.trim());
    if (url.protocol !== "https:" || url.port || url.username || url.password) return "";
    const host = url.hostname.replace(/^(www|m)\./, "");
    const parts = url.pathname.split("/").filter(Boolean);
    let id;
    if (host === "youtu.be" && parts.length === 1) id = parts[0];
    if (host === "youtube.com" && url.pathname === "/watch") id = url.searchParams.get("v");
    if (host === "youtube.com" && ["shorts", "embed", "live"].includes(parts[0]) && parts.length === 2) id = parts[1];
    if (host === "youtube-nocookie.com" && parts[0] === "embed" && parts.length === 2) id = parts[1];
    return id && videoPattern.test(id) ? id : "";
  } catch {
    return "";
  }
}

export function exerciseVideo(item, fallback) {
  const id = item.media ? item.media.video : fallback;
  return typeof id === "string" && videoPattern.test(id) ? id : "";
}

async function compress(file) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 12 * 1024 * 1024) throw Error();
  const bitmap = await createImageBitmap(file);
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 50000000) throw Error();
    const canvas = document.createElement("canvas");
    for (const edge of [1440, 1080, 800, 600]) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      context.fillStyle = "white";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL("image/jpeg", .82);
      if (data.startsWith("data:image/jpeg;base64,") && data.length <= 524311) return data;
    }
    throw Error();
  } finally {
    bitmap.close();
  }
}

export async function showExerciseImage(slot, item, load) {
  slot.textContent = "Loading image...";
  try {
    const { image } = await load(item);
    if (!image?.startsWith("data:image/jpeg;base64,")) throw Error();
    const img = document.createElement("img");
    img.alt = item.name;
    img.src = image;
    await img.decode();
    slot.replaceChildren(img);
  } catch {
    slot.textContent = "Image unavailable. ";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "Retry";
    retry.onclick = () => showExerciseImage(slot, item, load);
    slot.append(retry);
  }
}

export function bindDemonstration(form, item, fallback, load) {
  const box = form.querySelector(".rx-media");
  const submit = form.querySelector('[type="submit"]');
  const video = box.querySelector("[data-video]");
  const picker = box.querySelector('[type="file"]');
  const link = box.querySelector('[type="url"]');
  const preview = box.querySelector(".rx-preview");
  const clear = box.querySelector("[data-clear]");
  const alert = box.querySelector("[role=alert]");
  let change;
  const current = () => change === undefined ? item.media : change;

  function render() {
    stopMedicalExerciseVideos(preview);
    alert.textContent = "";
    const media = current();
    const editing = media?.kind === "video";
    const id = exerciseVideo({ media }, fallback);
    const image = media?.image || media?.kind === "image";
    link.disabled = link.hidden = !editing;
    link.setCustomValidity(editing && !id ? "Enter a valid YouTube link." : "");
    video.setAttribute("aria-pressed", String(Boolean(editing || media?.video)));
    clear.hidden = !media;
    clear.textContent = fallback ? "Restore library video" : "Remove";
    preview.replaceChildren();
    if (image) {
      const slot = document.createElement("div");
      preview.append(slot);
      void showExerciseImage(slot, item, media.data ? () => ({ image: media.data }) : load);
    } else if (id) {
      const play = document.createElement("button");
      play.type = "button";
      play.className = "rx-video";
      play.setAttribute("aria-label", "Preview video");
      play.innerHTML = `<img alt="" referrerpolicy="no-referrer" src="https://i.ytimg.com/vi/${id}/hqdefault.jpg">`;
      play.onclick = () => {
        preview.classList.add("playing");
        void mountMedicalExerciseVideo(preview, { rehabVideoId: id, name: form.elements.name.value || "Exercise" }, escape, box);
      };
      preview.append(play, document.createTextNode(media ? "YouTube video" : "Library video"));
    }
    preview.classList.remove("playing");
  }

  video.onclick = () => {
    if (change?.kind !== "video") {
      link.value = current()?.video ? "https://youtu.be/" + current().video : "";
      change = { kind: "video", video: youtubeId(link.value) };
      render();
    }
    link.focus();
    link.select();
  };
  link.oninput = () => {
    change = { kind: "video", video: youtubeId(link.value) };
    render();
  };
  box.querySelector("[data-image]").onclick = () => picker.click();
  picker.onchange = async () => {
    const [file] = picker.files;
    if (!file) return;
    picker.value = "";
    box.inert = submit.disabled = true;
    alert.textContent = "Preparing image...";
    try {
      change = { kind: "image", data: await compress(file) };
      render();
    } catch {
      alert.textContent = "Choose a JPG, PNG or WebP image up to 12 MB.";
    } finally {
      box.inert = submit.disabled = false;
    }
  };
  clear.onclick = () => {
    change = null;
    link.value = "";
    render();
    video.focus();
  };
  render();
  return () => change;
}
