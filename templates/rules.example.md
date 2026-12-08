# Audit Invariants

Machine-checked (any breach => BLOCKED). One rule per line:

- forbid-path: migrations/applied/**
- forbid-dep: lodash
- require-pattern: declare(strict_types=1) in **/*.php

Free-text (evaluated by the model, best effort; a breach => BLOCKED):

- No new HTTP endpoint without an auth middleware.
- Schema changes must ship a rollback migration.
