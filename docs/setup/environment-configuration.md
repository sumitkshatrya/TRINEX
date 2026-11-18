# Environment Configuration

DeskPilot AI uses environment variables configured in `.env` at the root directory.

Refer to `.env.example`:
```ini
# Server Configuration
PORT=4000
NODE_ENV=development
API_HOST=localhost
ALLOWED_ORIGINS=http://localhost:5173,http://localhost:4000

# Security & Secrets
JWT_SECRET=
SESSION_SECRET=
LOCAL_AGENT_AUTH_TOKEN=

# AI Provider Configuration (Optional)
OPENAI_API_KEY=
OPENAI_MODEL=gpt-4o
AI_FALLBACK_PROVIDER=heuristic

# Database Configuration
DATABASE_TYPE=sqlite
DATABASE_FILE=./data/deskpilot.sqlite
```
Never commit the `.env` file to version control.
