# Single HTML File

````
Refactor the app, respond in a single ```html block

1. Keep the same features and hevaiors
2. Make the code more concise but also easier to maintain
3. Better organize css. Use css variables. Nesting is allowed (modern css)
4. Better organize js. General to specfic. constants first, then main loop, finally pure helpers
5. Write concise code with modern syntax, such as inline ternary, arrow functions, destructuring/spreading, but keep whitespace for readability
6. Use self-evident naming. Avoid comments unless in unique edge cases
````

# Multi-File Repo

```
Keep the behavior unchanged but refactor the code:

- consise
  - use modern js features, inline arrow functions, destructuring, spread, ternary operators...
  - but keep white space for readability.
  - avoid comments. Use descriptive names instead. Only use comment for hacks/workarounds
- code organization
  - prioritize clarity, then extensibility and modularity (low coupling, high cohesion)
  - avoid duplicated logic
  - typical file should follow general to specific order to aid human understanding
- typescript
  - rely on implicit type inference
  - use explicit typing only if type inference fails
```

# General principle

```
1. **First principles over incremental patching:** Ask what structural root causes ("eigen solutions") generate whole classes of boilerplate, bugs, or runtime overhead — and be willing to boldly replace entire subsystems instead of layering workarounds.
2. **Plans are loose; hypotheses are falsifiable:** Never treat an upfront audit as truth. Turn every suspected bottleneck or bloat claim into a measurable hypothesis, instrument the real built app before touching code, and pivot whenever evidence contradicts intuition.
3. **Ruthless Marie Kondo trim pass:** Adding clean abstractions without deleting the old sprawl bloats the repo. Measure again mid-flight; if bundle size or LOC grew, run an explicit compression pass before finishing.
4. **Honest quantitative reporting:** Always finish with a Before vs. After table — including falsified hypotheses and any metric that regressed or traded off.

Consider deleting > editing > adding new code. In the end, the code lands in a globally optimal state that is tidy, healthy, and spark joy for future maintainers, without overfitting.

Now follow the refactor principles to tidy up the code base. Eliminate all the tech debt and give us a globally optimal and healthy codebase for future work.
```
