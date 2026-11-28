# C#/.NET deck rebuild — state (2026-11-27)

User rejected the first 87-card deck as too shallow on .NET internals; the old
file `Desktop\recall-csharp-dotnet.json` is deleted. Goal: end-to-end basics for
BOTH C# and .NET, with real depth on app startup ("where is Startup, how
services start up"), each answer Simple + Technical.

## Done
Research is complete — four web-fetch subagents read Microsoft Learn end to end
and returned card-ready facts (full reports in the "recall" session transcript,
same date). Agent IDs for follow-ups: a0d6823057697e2fc (startup/WebApplication),
a306e34c07fd729bc (DI + generic host), a611b1e7f4fa52eb9 (middleware + fundamentals),
aff2afac630caefde (managed execution + configuration/options/environments).

Key verified facts to build on: Program.cs 3 phases (CreateBuilder → Build →
Run); Run() order = hosted services StartAsync → pipeline built → Kestrel starts
→ ApplicationStarted; shutdown = ApplicationStopping → Kestrel drains → hosted
services stop reverse → ApplicationStopped; legacy Startup class
ConfigureServices-before-Configure mapping to minimal hosting; DI lifetimes +
captive dependency + scope validation (dev-only); middleware order rules
(UseCors before auth; first Run is terminal; response path reverses);
config precedence highest→lowest: command line → env vars → user secrets (dev)
→ appsettings.{Env}.json → appsettings.json; options pattern IOptions vs
Snapshot vs Monitor; CIL/JIT stub-patching execution model.

## Next steps
1. Author new deck file `Desktop\recall-csharp-dotnet.json`: ~12-13 decks —
   keep/refine the 5 C# decks (syntax, OOP, collections/LINQ, errors/null,
   async), rebuild .NET side as: Runtime & Execution; App Startup & Hosting;
   DI deep; Middleware & Request Pipeline; Configuration/Environments/Logging;
   EF Core basics; Web API essentials; plus Study Plan deck.
2. Validate with scratchpad validate-deck.js (checks schema, Simple+Technical,
   sanitizer-safe tags — escape &lt;T&gt; in fronts!).
3. User imports via app Settings → Import backup (user must also still run the
   Firestore wipe: `npx.cmd -y firebase-tools firestore:delete users --recursive
   --force --project recall-35713`).
