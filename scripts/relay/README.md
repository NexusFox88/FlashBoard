# Create Relay

Start a React AI usage dashboard with a local sample. Requires Node.js 22+ and npm. Choose a new directory. The installer never merges into an existing project.

```sh
npm create @flash_board/relay@latest my-relay
```

Open [127.0.0.1:4296](http://127.0.0.1:4296/). The sample makes no model requests. To create the project without starting a server add `-- --no-start`. To start PostgreSQL with Docker Compose and use an installed Ollama model add `-- --local`.

[Application and deployment](https://github.com/NexusFox88/relay-ai-usage-dashboard) · [中文说明](https://github.com/NexusFox88/relay-ai-usage-dashboard/blob/main/README.zh-CN.md) · [Event adapters](https://www.npmjs.com/package/@flash_board/usage)
