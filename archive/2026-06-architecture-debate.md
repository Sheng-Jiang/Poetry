# Architecture Debate: Enforcing Classical Poetry Constraints

## The Problem Statement
Currently, the application relies on "prompt engineering" to enforce strict classical Chinese poetry constraints (格律 - *Gelu*) and rhyming schemes (平水韵 - *Pingshui Yun*). We explicitly tell Gemini the exact tone structure (e.g., 平平仄仄平) and the exact valid rhyming characters in the prompt.

**The Issue:** Large Language Models like Gemini generate text statistically. They often lack the rigid character-level, phonetic, and metric precision required for classical poetry. Relying on the LLM completely means the output frequently violates the constraints, undermining the core purpose of an app dedicated to strict *Gelu* inspection. We need a way to "do the matching ourselves" locally.

---

## Option 1: LLM + Local Verifier Loop (The Agentic Approach)

**How it works:**
1. Gemini generates an initial poem draft based on the user's prose and mood.
2. The draft is intercepted before being shown to the user and passed into our existing, deterministic `checkPoem` engine.
3. If `checkPoem` finds errors (出律, wrong rhyme), our local code parses the exact error locations (e.g., "Line 2, Character 3 must be Ping-tone; Line 4 rhyme is invalid").
4. A follow-up prompt is sent to Gemini automatically: *"Keep the poem, but replace character 3 in line 2 with a Ping-tone word, and fix the rhyme on line 4..."*
5. This loop repeats (up to a configurable limit) until the local engine validates it as 100% correct, and only then is it displayed to the user.

> [!TIP]
> **Pros:** Retains the natural poetic flow and creativity of the LLM while guaranteeing structural correctness. Relatively easy to implement since we already have the `checkPoem` engine.
> **Cons:** Increases latency (multiple API calls may be needed) and API token usage.

---

## Option 2: AI Keyword Extraction + Local Dictionary Assembly (The Algorithmic Approach)

**How it works:**
1. Gemini is used *strictly* as a Natural Language Understanding (NLU) tool to analyze the user's prose and extract a list of poetic keywords, themes, and imagery (e.g., `["明月", "思乡", "落花", "离愁"]`).
2. Our local application contains a vast, pre-indexed database of classical Chinese poetic vocabulary, mapped by *Pingshui* tones.
3. A local backtracking/search algorithm pieces together these keywords, filling in the gaps with valid connecting words from our database to perfectly match the requested metric template.

> [!WARNING]
> **Pros:** 100% deterministic, instant generation once keywords are extracted, zero risk of hallucinating out-of-bounds rhyming characters.
> **Cons:** Very difficult to achieve natural semantic flow. The resulting poems often feel like disjointed keyword stuffing or "Frankenstein" poetry. Requires building a massive, well-indexed local vocabulary database.

---

## Option 3: Character-by-Character Generation with Local Filtering (The Hybrid Approach)

**How it works:**
1. The poem is generated interactively. For the first word (e.g., 2 characters requiring "平平"), the system asks Gemini for 10 possible candidate words that fit the current mood.
2. The local application filters those 10 candidates against the `pingshui.ts` dictionary, discarding any that are not "平平".
3. The app selects the best remaining candidate, appends it to the poem, computes the next required tone (e.g., "仄仄"), and queries Gemini for the next word.

> [!NOTE]
> **Pros:** Guarantees absolute compliance at every step. Feels like pair-programming with the AI.
> **Cons:** Extremely high latency and complex state management, as it requires an API round-trip for almost every word or phrase in the poem.

---

## Next Steps
Please review these options. When you are ready to proceed, you can either click "Proceed" and specify your preferred option, or we can discuss further modifications to these architectures.
