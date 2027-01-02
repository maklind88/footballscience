import { expect, test } from "@playwright/test";
import {
  defaultHubState,
  placeholderWorkspaceContent,
  platformSidebarMoreOrder,
  platformSidebarPrimaryOrder,
  topIconMenuOrder,
} from "../src/core/workspace-defaults.mjs";

test("Workspace defaults expose stable hub workspaces and navigation order", () => {
  expect(defaultHubState.activeWorkspaceId).toBe("home");
  expect(defaultHubState.workspaces.find((workspace) => workspace.id === "home")?.hiddenFromNav).toBe(true);
  expect(defaultHubState.workspaces.find((workspace) => workspace.id === "admin")?.requiresAdmin).toBe(true);
  expect(defaultHubState.workspaces.find((workspace) => workspace.id === "idp")).toMatchObject({
    kind: "idp",
    title: "IDP",
  });
  const workspaceIds = defaultHubState.workspaces.map((workspace) => workspace.id);
  expect(workspaceIds).not.toContain("leaderboard");
  expect(defaultHubState.workspaces.map((workspace) => workspace.id)).not.toContain("game-simulator");
  expect(topIconMenuOrder[0]).toBe("schedule");
  expect(topIconMenuOrder).toContain("idp");
  expect(topIconMenuOrder).toContain("nutrition");
  expect(workspaceIds).not.toContain("nutrition"); // Assigned by the Nutrition API, never a shared hub setting.
  expect(topIconMenuOrder).not.toContain("leaderboard");
  expect(topIconMenuOrder).not.toContain("game-simulator");
  expect(topIconMenuOrder).not.toContain("skunks");
  expect(platformSidebarPrimaryOrder).toEqual([
    "player-profiles",
    "academy",
    "schedule",
    "periodization",
    "medical-team",
    "nutrition",
    "session-planner",
    "set-pieces-room",
    "idp",
    "analysis-room",
  ]);
  expect(platformSidebarMoreOrder).toEqual([
    "game-model",
    "performance-room",
    "scouting",
    "gameplan",
    "transfer-room",
    "staff",
    "skunks",
    "sdp",
    "season-review",
    "admin",
  ]);
  expect(placeholderWorkspaceContent).toEqual({});
});
