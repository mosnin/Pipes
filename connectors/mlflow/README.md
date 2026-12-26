# Track Fabric1 simulation evidence in MLflow

This optional Python connector takes the numeric file downloaded from **System studio → Checks → Evidence**. It works with [MLflow 3.19.0](https://github.com/mlflow/mlflow/tree/v3.19.0). No MLflow service or SDK is required to run the studio.

## Import locally

Use a separate environment and an access-controlled directory outside version control. The example assumes Python 3.12 and a download named `fabric1-evidence.json` in the working directory.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r connectors/mlflow/requirements.txt
.venv/bin/python connectors/mlflow/import_evidence.py fabric1-evidence.json --check
.venv/bin/python connectors/mlflow/import_evidence.py fabric1-evidence.json --directory ./study --traces
.venv/bin/mlflow ui --backend-store-uri "sqlite:///$PWD/study/fabric1.db" --host 127.0.0.1
```

Review the selected design, then expand the failed cases. Runs preserve hierarchy through MLflow parent tags. Candidate records carry version fingerprints and numbered controls. Child cases record scenario ordinals, solver samples, criteria, violations and declared reservation counts. With `--traces`, spans follow the containment tree. Their durations measure ingestion. They cannot substitute for execution telemetry. Code assessments are deterministic checks on imported numbers, independent of a language model. The source tag records simulation provenance.

Completed imports are looked up by packet digest and mode in the selected experiment. Re-importing identical bytes with the same mode returns the prior study. Use one writer per packet. Concurrent independent writers can race. Failed imports remain visible for diagnosis. The run-only and trace imports have separate identities.

## Data and trust

- The import format is `fabric1.evidence.v1`. The parser rejects additional fields, non-finite values, invalid ordinals, inconsistent thresholds, invalid hierarchies and oversized inputs. Only numerical evidence, fixed labels, version hashes and structural counts are accepted. There is no model loader or code execution step.
- Keep the private lookup index separate. Even a numeric packet can disclose sensitive volumes, limits or organizational structure. Files are portable evidence and can be modified. Check an important claim against the authenticated original and a server replay.
- Telemetry is disabled by the importer. By default it opens a SQLite database in the specified directory. To use a remote service, an operator must deliberately supply `--remote` and a trusted HTTPS `MLFLOW_TRACKING_URI`. Configure authentication using the service's supported secret injection mechanism. Never embed credentials in a URL, packet, model or repository.
- Use least-privilege permissions, validation of server certificates and a retention policy. Run locally with synthetic evidence before transferring anything externally. MLflow tracking, Admetos execution telemetry and monitoring are separate integrations.
