READ THE ORG CONSTITUTION FIRST, in this order, stopping at the first step that works:
1. `nw-hubman product path constitution` prints a folder: read it.
2. nw-hubman is installed but answers "not installed": run `nw-hubman product install constitution --yes`, then step 1.
3. No nw-hubman: use ~/.local/share/constitution; if it is missing, clone git@github.com:nayweelabs/constitution.git there; if it exists, `git -C ~/.local/share/constitution pull` to bring it to the latest.

If no step works, or the copy could not be brought to the latest, STOP and tell the user which step failed. Never work from a copy that may be old.
Then read this project's constitution/. A rule there holds unless the project overrides it by ID.

WORK FROM THE CARDS ON THE BOARD. ARCHIVED CARDS ARE IGNORED.

## This project

ui-kit (product ID `ui-kit`) is the org's shared UI kit, a library: tokens, the shell and the parts every web app takes from one place. The plan is the e-designer design in `.designer/ui-kit/` (G-PLAN-9); its releases are the MVPs.

- Change a token only in `tokens/tokens.json`, then run `go run ./cmd/ui-kit-tokens` and commit `css/tokens.css` with it.
- A new part or state is a case in `preview/cases.go`; `go test -run Golden -update` writes its golden HTML, which is reviewed like code.
- Look at it with `go run ./cmd/ui-kit-preview` (http://127.0.0.1:7790).
- Checks: `GOWORK=off go vet ./... && GOWORK=off go test -race -count=1 ./...` and `npm test`.
