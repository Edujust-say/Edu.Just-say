# Just-Say.in — School Property & Campus Management System

An expansion of the **just-say.in** Property Management ecosystem, built for managing school campuses, buildings, rooms, property assets, local vendors, and maintenance work orders across **Kanpur and nearby UP districts** (Kanpur Nagar, Kanpur Dehat, Unnao, Lucknow, Fatehpur, Kannauj, etc.).

## Quick Start

```bash
ruby server.rb
```

Open **http://localhost:8080** in your browser (override port with `PORT=3000 ruby server.rb`).

Zero external dependencies required — uses native macOS/Linux **Ruby** (`WEBrick`, `OpenSSL`, `JSON`, `SecureRandom`) and **SQLite3** (`data/just_say_school.db`).

## Demo Credentials

| Role | School ID | Username | Password |
| :--- | :--- | :--- | :--- |
| **Just-Say.in Super Admin** | *(select "Just-Say Admin" tab)* | `superadmin` | `JustSay@2026` |
| **Kanpur School Admin** | `KAN-GVS-001` | `principal` | `Kanpur@123` |
| **Kanpur Estate Officer** | `KAN-GVS-001` | `estate` | `Estate@123` |
| **Unnao School Admin** | `UNN-SVM-002` | `admin` | `Unnao@123` |

## Security Architecture

- **Password Hashing**: `PBKDF2-HMAC-SHA256` (100,000 iterations, per-user 16-byte random salt, constant-time comparison).
- **Session Management**: Server-side `sessions` table storing SHA-256 token digests + `HttpOnly; SameSite=Lax` HMAC-SHA256 signed cookies (`js_school_session`).
- **Brute-Force Protection**: 5 consecutive failed logins lock the account for 5 minutes.
- **Multi-Tenant Isolation & RBAC**: Every `/api/school/*` query and mutation is strictly scoped by `current_user['school_id']`. Only `super_admin` can access `/api/admin/*` to create/suspend School IDs and reset school admin passwords.
- **Security Headers**: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Cache-Control: no-store` on API responses.
