import { buildVideoAnalysisApiUrl } from "../video-analysis.routes.js";
import { createVideoRequest } from "./videoRequest.js";

export function createCodingTemplateRepository(context = {}) {
  const requestJson = createVideoRequest("Coding template", context.getAuthToken);
  return {
    list(limit = 20) {
      return requestJson(buildVideoAnalysisApiUrl("coding-templates", { limit }), { method: "GET" });
    },
    save(template = {}) {
      return requestJson(
        buildVideoAnalysisApiUrl("save-coding-template"),
        { method: "POST", body: JSON.stringify({ action: "save-coding-template", template }) }
      );
    },
    archive(templateId) {
      const action = "archive-coding-template";
      return requestJson(buildVideoAnalysisApiUrl(action), {
        method: "POST", body: JSON.stringify({ action, templateId }),
      });
    },
  };
}
