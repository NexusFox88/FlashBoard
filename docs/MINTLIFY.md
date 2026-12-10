# Publishing the documentation site

Public site: https://flashboard.mintlify.site

Mintlify connects to NexusFox88/FlashBoard, branch main, content directory docs/site. The GitHub app triggers deployment on pushes. No deployment token belongs in the repository.

Edit the canonical Markdown in docs/ or skills/flashboard/, then run npm run docs:site. Commit the generated docs/site/\*.mdx alongside source changes. The generator maps cross-page links and escapes prose for MDX. Edit the landing page docs/site/index.mdx and navigation docs/site/docs.json directly. Shared marketing assets are copied from docs/brand and docs/dashboard-demo.gif.

The generator also bundles docs/DATA_SOURCES.md into the Skill as references/data-sources.md, rewriting its technical-reference link for installed use. Edit the canonical database guide, not the generated Skill copy.

The Verify documentation CI workflow checks this bundled guide, generated pages and copied brand assets without changing files. It fails with a regeneration command when source and published content diverge. It also validates the Mintlify build and checks links.

Validate before publishing:

```sh
npm run docs:site
npm run docs:site:check
npm run docs:check
cd docs/site
npx --yes --registry=https://registry.npmjs.org mint validate
npx --yes --registry=https://registry.npmjs.org mint broken-links
```

After pushing, verify a successful deployment in Mintlify and open the public quickstart. The online interactive sample remains hosted on GitHub Pages and is distinct from the documentation site.
