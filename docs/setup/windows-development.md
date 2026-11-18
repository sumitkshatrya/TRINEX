# Windows 11 Development Setup Guide

## Requirements
- Windows 10/11 64-bit
- Node.js v20.0+ (Tested on v24.15.0)
- npm v10.0+ (Tested on 11.12.1)
- PowerShell 5.1+ or PowerShell 7+

## Initial Setup
1. Clone the project:
   ```powershell
   git clone https://github.com/skumar/deskpilot-ai.git
   cd "d:\DESKPILOT AI"
   ```
2. Install npm dependencies across all workspaces:
   ```powershell
   npm install
   ```
3. Compile all packages:
   ```powershell
   npm run build
   ```
4. Run the automated test suite:
   ```powershell
   npm --workspace=@deskpilot/tests run test:native
   ```
