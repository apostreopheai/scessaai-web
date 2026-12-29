# ScessaAI opening routes

All URLs use the existing domain; only the path changes.

| Screen | Path |
|---|---|
| App opening | `/` |
| Cloudflare verification | `/verification` |
| Login | `/login` |
| Name and username setup | `/profile-setup` |
| Age verification | `/age-verification` |
| ChatScreen | `/chat` |

The ChatScreen supports at least two independent Firebase account sessions. Add accounts from the profile menu, switch between saved accounts there, and log out of the current account to return to `/login`. Logging out does not sign out the other saved Firebase Auth sessions.