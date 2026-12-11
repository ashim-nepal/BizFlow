# Local development notes

- Never store real credentials in tracked files. Use `backend/.env` (gitignored).
- `privateNotes.txt` is ignored by git and should not contain secrets.
- If a database credential was ever shared or committed, rotate it immediately in Aiven.

## Backend env
Copy `backend/.env.example` to `backend/.env` and set local values.

## Frontend env
Copy `frontend/.env.example` to `frontend/.env` and set `VITE_API_URL`.
