import { CHAT_PDF_ASSET_BASE } from "./chat-pdf-assets.mjs";

const maxPageWidth = 960;
const maxPageHeight = 2400;
const maxCanvasPixels = 6000000;

const viewerMarkup = `
  <div class="dashboard-chat-pdf-preview">
    <div class="dashboard-chat-pdf-navigation">
      <button type="button" aria-label="Previous PDF page" hidden>Previous</button>
      <span role="status" aria-live="polite">Preparing PDF…</span>
      <button type="button" aria-label="Next PDF page" hidden>Next</button>
    </div>
    <div class="dashboard-chat-pdf-scroll" role="region" aria-label="PDF page" tabindex="0">
      <canvas class="dashboard-chat-pdf-page" role="img" hidden></canvas>
    </div>
  </div>`;

export function mountDashboardChatPdfPreview(container, blob, onError) {
  container.innerHTML = viewerMarkup;
  const [previous, next] = container.querySelectorAll("button");
  const navigation = container.querySelector(".dashboard-chat-pdf-navigation");
  const status = container.querySelector("[role='status']");
  const scroller = container.querySelector(".dashboard-chat-pdf-scroll");
  const canvas = container.querySelector("canvas");
  let loadingTask;
  let renderTask;
  let pdf;
  let currentPage = 1;
  let changingPage = false;
  let disposed = false;

  const showError = (error) => {
    if (!disposed) onError(error);
  };

  async function showPage(pageNumber) {
    status.textContent = `Preparing page ${pageNumber}…`;
    canvas.hidden = true;
    const page = await pdf.getPage(pageNumber);
    if (disposed) return;

    const original = page.getViewport({ scale: 1 });
    const width = Math.max(1, Math.min(scroller.clientWidth - 24, maxPageWidth));
    const scale = Math.min(width / original.width, maxPageHeight / original.height);
    const viewport = page.getViewport({ scale });
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(maxCanvasPixels / (viewport.width * viewport.height)));
    canvas.width = Math.max(1, Math.floor(viewport.width * pixelRatio));
    canvas.height = Math.max(1, Math.floor(viewport.height * pixelRatio));
    canvas.style.width = `${viewport.width}px`;

    renderTask = page.render({ canvas, viewport, transform: [pixelRatio, 0, 0, pixelRatio, 0, 0] });
    await renderTask.promise;
    renderTask = undefined;
    if (disposed) return;

    page.cleanup();
    currentPage = pageNumber;
    const pageLabel = `Page ${pageNumber} of ${pdf.numPages}`;
    status.textContent = pageLabel;
    navigation.hidden = pdf.numPages === 1;
    canvas.setAttribute("aria-label", pageLabel);
    canvas.hidden = false;
    scroller.scrollTop = 0;
    previous.hidden = next.hidden = false;
    const focusedControl = container.ownerDocument.activeElement;
    previous.disabled = pageNumber === 1;
    next.disabled = pageNumber === pdf.numPages;
    if ((focusedControl === previous && previous.disabled) || (focusedControl === next && next.disabled)) {
      scroller.focus({ preventScroll: true });
    }
  }

  async function load() {
    const assets = new URL(CHAT_PDF_ASSET_BASE, window.location.href);
    const [pdfjs, data] = await Promise.all([import(new URL("pdf.min.mjs", assets).href), blob.arrayBuffer()]);
    if (disposed) return;
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdf.worker.min.mjs", assets).href;
    loadingTask = pdfjs.getDocument({
      data,
      cMapUrl: new URL("cmaps/", assets).href,
      standardFontDataUrl: new URL("standard_fonts/", assets).href,
      wasmUrl: new URL("wasm/", assets).href,
      iccUrl: new URL("iccs/", assets).href,
      useWasm: false,
      isEvalSupported: false,
    });
    pdf = await loadingTask.promise;
    if (!disposed) await showPage(currentPage);
  }

  const changePage = async (offset) => {
    if (disposed || changingPage) return;
    changingPage = true;
    try {
      await showPage(currentPage + offset);
    } catch (error) {
      showError(error);
    } finally {
      changingPage = false;
    }
  };

  previous.addEventListener("click", () => void changePage(-1));
  next.addEventListener("click", () => void changePage(1));
  void load().catch(showError);

  return () => {
    disposed = true;
    renderTask?.cancel();
    void loadingTask?.destroy().catch(() => {});
  };
}
