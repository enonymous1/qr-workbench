# Workflows

Every GitHub Actions workflow and third-party action this repo uses, who
publishes it, and what it is for. All actions are published by GitHub
(the `actions` organization); this repo uses no third-party actions.

## `.github/workflows/deploy.yml`: Deploy to GitHub Pages

Runs on pushes to `main` and on manual dispatch. Three separate jobs, in
order, so a failed deploy can be re-run without rebuilding:

1. **test**: install, run the Vitest suite, typecheck.
2. **build**: install, production build into `dist/`, upload the Pages
   artifact.
3. **deploy**: publish the artifact to GitHub Pages (main branch only).

Splitting upload and deploy into separate jobs avoids the
"Found 0 artifact(s)" transient that hits single-job Pages deploys.

### Actions used

| Action | Vendor | Link | Typical usage here |
| --- | --- | --- | --- |
| `actions/checkout@v6` | GitHub | https://github.com/actions/checkout | Check out the repo at the start of the test and build jobs. |
| `actions/setup-node@v6` | GitHub | https://github.com/actions/setup-node | Install Node.js 24 and cache npm downloads between runs. |
| `actions/configure-pages@v6` | GitHub | https://github.com/actions/configure-pages | Read the repo's Pages configuration before uploading the artifact. |
| `actions/upload-pages-artifact@v5` | GitHub | https://github.com/actions/upload-pages-artifact | Package `dist/` as the `github-pages` artifact the deploy job publishes. |
| `actions/deploy-pages@v5` | GitHub | https://github.com/actions/deploy-pages | Publish the uploaded artifact to GitHub Pages and report the page URL. |

## Dependabot (`.github/dependabot.yml`)

Not a workflow, but automation worth naming: Dependabot (GitHub) opens
grouped update pull requests monthly, one group for npm dependencies and
one for GitHub Actions versions, so updates arrive as two reviewable PRs
instead of a stream of single-package ones.
