import test from "node:test";
import assert from "node:assert/strict";
import { competencies, departments } from "../src/modules/sdp/catalog.mjs";

const coverage = {
  Coaching: ["Football Understanding", "Session Design", "Teaching & Learning", "Observation",
    "Coaching Interventions", "Player Development", "Match Management"],
  Goalkeeping: ["Goalkeeper Development", "Technical Coaching", "Tactical Integration",
    "Session Design", "Individualization", "Performance Analysis"],
  Performance: ["Physical Development", "Load Management", "Individualization",
    "Testing & Monitoring", "Football Integration", "Performance Planning"],
  Medical: ["Clinical Reasoning", "Rehabilitation", "Return to Play",
    "Injury Prevention", "Player Education", "Interdisciplinary Collaboration"],
  Analysis: ["Football Understanding", "Data Interpretation", "Video Analysis",
    "Training Analysis", "Actionable Insights", "Data Communication"],
  "Soccer Operations": ["Planning", "Logistics", "Anticipation",
    "Resource Management", "Operational Efficiency", "Problem Solving"],
  "Player Care": ["Onboarding", "Player Support", "Relationship Building", "Family Integration", "Resource Coordination"],
  "Leadership & Management": ["Mentorship", "Delegation", "Culture Development",
    "Decision Making", "Staff Development", "Organizational Learning"],
};

test("All eight departments reference the same competencies for overlapping work", () => {
  assert.deepEqual(departments, Object.keys(coverage));
  assert.equal(competencies.length, 55);
  assert.equal(new Set(competencies.map(c => c.id)).size, competencies.length);
  assert.equal(new Set(competencies.map(c => c.name.toLowerCase())).size, competencies.length);
  for (const c of competencies) {
    assert.match(c.id, /^[a-z]+(?:-[a-z]+)*$/);
    assert.equal(c.category, c.departments.length ? "Professional" : "Core");
    assert.equal(new Set(c.departments).size, c.departments.length);
    assert.ok(c.departments.every(d => departments.includes(d)));
  }
  const core = competencies.filter(c => c.category === "Core").map(c => c.name);
  assert.deepEqual(core, ["Leadership", "Ownership", "Initiative", "Communication", "Collaboration",
    "Execution", "Professionalism", "Critical Thinking", "Adaptability", "Continuous Learning"]);
  for (const [department, expected] of Object.entries(coverage)) {
    const actual = competencies.filter(c => c.departments.includes(department)).map(c => c.name);
    assert.deepEqual(actual.sort(), [...expected].sort(), department);
  }
});

test("Each competency has a distinctive definition, behaviours, prompts, practice and evidence", () => {
  const content = new Set();
  for (const c of competencies) {
    assert.ok(c.definition.trim(), c.id);
    const lines = [c.definition];
    for (const key of ["behaviours", "questions", "opportunities", "evidence"]) {
      assert.ok(Array.isArray(c[key]) && c[key].length >= 3, c.id + " " + key);
      lines.push(...c[key]);
    }
    for (const question of c.questions) assert.match(question, /\?$/);
    for (const line of lines) {
      assert.ok(line.length && line.trim() === line, c.id);
      assert.equal(content.has(line), false, "Repeated guidance in " + c.id + " — " + line);
      content.add(line);
    }
  }
});
