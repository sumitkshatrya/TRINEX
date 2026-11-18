# Digital Context Graph

The Digital Context Graph is a structured, permission-aware memory representation of the user's computing environment.

## Node Types
- `application`: Discovered Windows software (VS Code, Chrome, Terminal, etc.)
- `process`: Currently active running processes and window titles
- `directory`: Authorized project folders
- `project`: Codebase workspaces with recognized frameworks
- `git_repository`: Version control branches and origin remotes
- `database_service`: Database instances (MongoDB Atlas, local SQLite)
- `skill`: Automated reusable skills in the Skill Forge
- `device`: Connected companions (Android, iOS, local desktop)

## Relationships (Edges)
- `runs`: Application &rarr; Process
- `contains`: Directory &rarr; Project
- `connects_to`: Project &rarr; Database
- `executes_with`: Skill &rarr; Application
- `owns`: User &rarr; Resource
