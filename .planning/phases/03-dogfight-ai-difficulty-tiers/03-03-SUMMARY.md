---
phase: 03-dogfight-ai-difficulty-tiers
plan: "03"
status: complete
requirements-completed: [AI-06, AI-07]
---

Pilot Settings and Mission Select share one labelled difficulty control. The solo launch captures the saved preference and retries retain it. EntityManager supplies the sortie default for both initial and later spawns, with authored enemy overrides. Four per-pilot profiles affect ten decision parameters and use injectable random sources. Existing airframe and hit rules are shared.
