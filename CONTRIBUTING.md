# Contributing & Governance

Thank you for reviewing **Intelix**!

## Hackathon Submission Notice
This repository is published strictly for **hackathon evaluation** under the proprietary terms in [`LICENSE`](./LICENSE) (**All Rights Reserved**).

- External pull requests are currently **closed** while judging is underway to preserve a clean, auditable submission history and maintain the cryptographic `integrity.manifest.json` seal.
- Judges and mentors are warmly invited to test all presets via the interactive dashboard (`http://127.0.0.1:8080`) or run the automated verification test suite:
  ```bash
  pytest
  # or
  python -m unittest discover -s tests
  ```

## Re-Sealing After Authorized Maintainer Edits
Whenever an authorized team maintainer updates a protected module, regenerate the SHA-256 manifest before committing:
```bash
python security_guard.py --seal
python security_guard.py --verify
```
