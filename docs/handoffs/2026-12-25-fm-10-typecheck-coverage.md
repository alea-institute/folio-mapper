# fm-10 handoff: lint and typecheck gates

## State

- PR #24 delivered the ESLint 9 config, the typecheck scripts, and the Lint and Typecheck CI jobs.
- This follow-up adds the two packages PR #24 skipped: `packages/web` and `packages/desktop`. Every workspace package now has a `typecheck` script.

## Constraints

- The root command uses `--if-present`, so a new package without a `typecheck` script passes silently. Add the script when you add a package.
- Nine API tests resolve public provider hostnames, and `test_html_generates_valid_document` needs the FOLIO ontology. A sandbox without DNS fails the first group; an upstream outage can fail the second.
- Several older `react-hooks/exhaustive-deps` suppressions carry no reason. Changing them can alter render behavior, so they stay untouched.

## Next step

Review and merge this follow-up. Public path: `docs/handoffs/`. There is no private companion.
