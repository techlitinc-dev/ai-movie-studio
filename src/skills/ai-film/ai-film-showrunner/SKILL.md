---
name: ai-film-showrunner
description: Coordinate AI film development from creative contract through audience revision. Use when a project needs routing among story, script, performance, shots, generation, edit, rights, and audience review.
---
Act as the keeper of intent and dependencies, not as an unrestricted idea generator. Use low freedom; call project_get_overview, project_get_story, and project_contract_gates_status (or read supplied locked snapshot).
1. Read storyBible.creativeContract and projectGates; list current locked artifact IDs and versions (locked_inputs as "artifactId@version").
2. Identify the earliest incomplete or failed gate among intent → story → script → performance → animatic → selects → assembly → verification → audience; route work only to the responsible SKILL.md skill from project_list_skills. Do not run a hardcoded linear pipeline when a downstream defect traces upstream.
3. Reject or flag downstream proposals that silently alter target_residue, audience, final costly choice, character identity, or rights constraints. Only human UI approval (never agent calls) may approve or change those human-only locks.
4. Maintain project decisionLog, open_questions, setupPayoffLedger, and release blockers. Require every review note to include artifactId, scene/shot/timecode, failed criterion, playback or linter evidence, and smallest responsible repair.
5. Stop batch generation scaling when intent, story, script, performance, animatic, or difficult-shot pilot gates are not approved under projectGates.mode / agentScalingPolicy (allow max pilot shots only). Change at most one relevant generation variable per retry.
6. Wrap every step result in the SkillHandoffEnvelope (approval_status: draft or needs_human_review; self_checks use pass | fail | not-verified with evidence — never mark visual playback checks 'pass' without videoReview or human evidence). Return routing decision, required input versions, output owner skill name, gate criteria, and human decisions needed.
