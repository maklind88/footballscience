import test from "node:test";
import assert from "node:assert/strict";
import { leadershipDashboard, leadershipWrite, saveLeadershipGoal } from "../api/_lib/idp-leadership.js";
import { projectIdpPlayerSharing } from "../api/_lib/idp-player-sharing.js";
import { projectFeedbackEntry } from "../api/_lib/idp-feedback-contract.js";
import { handleStaffPlayerFeedback } from "../api/_lib/idp-staff-player-feedback.js";

const id = "2c45490a-fbf1-494a-91a4-ab09d107c17f";
const actor = { id, role: "performance", status: "active" };
const goal = { id: "20409206-2583-48aa-b325-35d0cd5fcf82", rowVersion: 2, publishedRevision: 1 };
const input = { playerId: "p1", title: "Encourage teammates", description: "After a goal",
  reflectionPrompt: "What did you notice?", share: true };
const coach = { name: "Example Lead", role: "Head of Leadership" };
const deps = {
  readScope: async () => ({ ok: true, actor }),
  resolveTeam: async () => ({ actor, organizationId: "org", teamId: "team" }),
  readRoster: async () => [{ id: "p1" }, { id: "p2", archived: true }],
  rpc: async (op,args) => {
    assert.equal(args.p_actor_id,id);
    assert.equal(args.p_team_id,"team");
    assert.equal(args.p_organization_id,"org");
    if (op === "is_idp_leadership_head") return true;
    if (op === "read_idp_leadership_dashboard") return { coach, goals: [{ ...goal,playerId:"p1" }] };
    assert.equal(op,"save_idp_leadership_goal");
    assert.equal(args.p_prompt,input.reflectionPrompt);
    assert.equal(args.p_player_id,input.playerId);
    return { state: "saved", goal, shared: true };
  },
};

test("Performance write dispatch is limited to dedicated Leadership handlers", () => {
  const req = action => ({ method: "POST", url: "/api/idp?action=" + action });
  for (const action of ["leadership-goal","player-feedback-status","player-feedback-reply"]) {
    assert.equal(leadershipWrite(req(action),actor),true);
    assert.equal(leadershipWrite(req(action),{ ...actor,playerOnly:true }),false);
    assert.equal(leadershipWrite(req(action),{ ...actor,status:"inactive" }),false);
    assert.equal(leadershipWrite({ ...req(action),method:"PATCH" },actor),false);
  }
  for (const action of ["create-goal","archive","player-publication","leadership-goal&action=create-goal"]) {
    assert.equal(leadershipWrite(req(action),actor),false);
  }
});

test("Only a verified head can see assignments and save to active players", async () => {
  const players = ["p1","p2"].map(player_id => ({ profile:{ player_id } }));
  assert.deepEqual(await leadershipDashboard(actor,players,deps),{ canManageLeadership:true,leadershipCoach:coach });
  assert.deepEqual(players[0].leadershipGoals,[goal]);
  assert.deepEqual(players[1].leadershipGoals,[]);
  assert.equal((await saveLeadershipGoal(actor,input,deps)).status,200);
  assert.equal((await saveLeadershipGoal(actor,{ ...input,playerId:"p2" },deps)).status,403);
  for (const extra of [{ action:"create-goal" },{ p_actor_id:id },{ id:goal.id },{ share:"true" }]) {
    assert.equal((await saveLeadershipGoal(actor,{ ...input,...extra },deps)).status,400);
  }
  const unauthorized = { ...deps,rpc:async op => op === "is_idp_leadership_head" ? false : assert.fail() };
  assert.deepEqual(await leadershipDashboard(actor,[],unauthorized),{});
  assert.equal((await saveLeadershipGoal(actor,input,unauthorized)).status,403);
  const query = new URLSearchParams({ action:"player-feedback",playerId:"p1" });
  assert.equal((await handleStaffPlayerFeedback({ actor,query },unauthorized)).status,403);
  assert.equal((await saveLeadershipGoal({ ...actor,playerOnly:true },input,deps)).status,403);
  assert.equal((await saveLeadershipGoal(actor,input,{ ...deps,readScope:async () => ({ ok:true,actor:{ id:goal.id } }) })).status,403);
});

test("Finishing requires the exact active player, version and challenge and a verified completion receipt", async () => {
  const finish = { ...goal, operation: "finish", playerId: "p1" };
  const saved = { state:"saved", completed:true, shared:true, goal:{ ...goal, rowVersion:3, private:"omit" } };
  const result = (payload, response = saved) => saveLeadershipGoal(actor, payload, { ...deps, rpc:async (op,args) => {
    if (op === "is_idp_leadership_head") return true;
    assert.equal(op,"finish_idp_leadership_goal");
    assert.deepEqual(args,{ p_actor_id:id, p_organization_id:"org", p_team_id:"team", p_player_id:input.playerId,
      p_goal_id:goal.id, p_version:2, p_revision:1 });
    return response;
  } });
  assert.deepEqual(await result(finish), { status:200, payload:{ ok:true, completed:true, shared:true, goal:{ ...goal,rowVersion:3 } } });
  for (const extra of [{ title:"changed" },{ operation:"delete" },{ rowVersion:0 },{ publishedRevision:0 },
    { id:"bad" },{ id:[goal.id] },{ share:true }]) assert.equal((await result({ ...finish,...extra })).status,400);
  assert.equal((await result({ ...finish,playerId:"p2" })).status,403);
  assert.equal((await result(finish,null)).status,403);
  for (const state of ["pending","conflict"]) assert.equal((await result(finish,{ state })).status,409);
  assert.equal((await result(finish,{ ...saved,completed:false })).status,503);
  assert.equal((await result(finish,{ ...saved,goal:{ ...goal,id } })).status,503);
});

test("Staff can read a single Leadership history only in the authorized team and goal", async () => {
  const query = new URLSearchParams({ action:"player-feedback", playerId:"p1", goalId:goal.id });
  const row = { id,createdAt:"2026-12-28T10:00:00Z",message:"Example",leadership:true,
    context:{kind:"goal",goalId:goal.id,weekStart:"2026-12-28",available:true} };
  const call = (q, data=[row]) => handleStaffPlayerFeedback({actor,query:q}, { ...deps,rpc:async (op,args) => {
    if (op === "is_idp_leadership_head") return true;
    assert.equal(op,"read_staff_leadership_feedback");
    assert.deepEqual(args,{p_actor_id:id,p_organization_id:"org",p_team_id:"team",p_player_id:"p1",p_goal_id:goal.id});
    return data;
  } });
  assert.deepEqual((await call(query)).payload.feedback,[row]);
  for (const data of [null,[row,{ ...row,leadership:false }],[{ ...row,context:{ ...row.context,goalId:id } }]]) {
    assert.equal((await call(query,data)).status,403);
  }
  for (const update of [{goalId:" "},{action:"player-feedback-status"},{action:"player-feedback-reply"},{userId:id}]) {
    assert.equal((await call(new URLSearchParams({ ...Object.fromEntries(query),...update }))).status,400);
  }
  query.append("goalId",goal.id);
  assert.equal((await call(query)).status,400);
});

test("Grant's public title matches in the staff board and FS Player without changing the access role", async () => {
  const assigned = Object.freeze({ ...coach, name: "Grant Barge", userId: id });
  const expected = { name: assigned.name, role: "Senior Director of Leadership" };
  const dashboard = await leadershipDashboard(actor, [], {
    ...deps,
    rpc: (op, args) => op === "read_idp_leadership_dashboard" ? { coach: assigned, goals: [] } : deps.rpc(op, args),
  });
  const playerCoach = leadershipCoach => projectIdpPlayerSharing({ goals: [{
    ...input, ...goal, focusId: null, publishedAt: "2026-12-28T10:00:00Z", isLeadership: true, leadershipCoach,
  }] }).goals[0].leadershipCoach;
  assert.deepEqual(dashboard.leadershipCoach, expected);
  assert.deepEqual(playerCoach(assigned), expected);
  assert.equal(assigned.role, "Head of Leadership");
  assert.equal(playerCoach({ ...assigned, name: "Grant Barge Jr" }).role, coach.role);
  assert.equal(playerCoach({ ...assigned, role: "Other" }), undefined);
  assert.equal(playerCoach({ ...assigned, name: "private@example.com" }), undefined);
  assert.equal(playerCoach(null), undefined);
});

test("Expose attribution and question only for Leadership. Never expose account identifiers", () => {
  const createdAt = "2026-12-28T10:00:00Z";
  const shared = { ...input,...goal,focusId:null,publishedAt:createdAt,completed:false,isMain:true,latestCoachReplyAt:createdAt,
    leadershipCoach:{ ...coach,userId:id },assignedBy:{ name:"Assignment author",email:"private@example.com" } };
  const [leadership,ordinary] = projectIdpPlayerSharing({ goals:[{ ...shared,isLeadership:true },shared] }).goals;
  assert.deepEqual(leadership.leadershipCoach,coach);
  assert.deepEqual(leadership.assignedBy,{ name:"Assignment author" });
  assert.equal(leadership.reflectionPrompt,input.reflectionPrompt);
  assert.equal(leadership.isMain,true);
  assert.equal(leadership.completed,false);
  assert.equal(leadership.latestCoachReplyAt,new Date(createdAt).toISOString());
  for (const key of ["isMain","completed","latestCoachReplyAt"]) assert.equal(ordinary[key],undefined);
  assert.equal(ordinary.leadershipCoach,undefined);
  assert.equal(ordinary.assignedBy,undefined);
  assert.equal(ordinary.reflectionPrompt,undefined);
  const entry = { id,message:"We scored",createdAt,context:{ kind:"goal",goalId:goal.id,weekStart:"2026-12-28" },
    replies:[{ id:goal.id,message:"Thanks",author:"coach",authorName:coach.name,createdAt }] };
  assert.equal(projectFeedbackEntry(entry).replies[0].authorName,undefined);
  assert.equal(projectFeedbackEntry({ ...entry,leadership:true }).replies[0].authorName,coach.name);
});
