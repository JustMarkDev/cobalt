# Railway configuration

`railway.ts` defines the Railway project: services, databases, buckets, domains
and variables.

```bash
railway config plan    # preview, changes nothing
railway config apply   # apply after confirming
railway config pull    # import the current project into code
```

- Resources missing from the file can be **deleted** by an apply. Review the plan
  first; without a prompt, deletions need `--confirm-destructive`.
- Secrets appear as `preserve()`, which keeps their value. Avoid
  `pull --include-variables`: it writes unsealed secrets into the file.
- In CI, save the reviewed plan with `plan --out railway-plan.json` and apply it
  with `apply --plan railway-plan.json`.
