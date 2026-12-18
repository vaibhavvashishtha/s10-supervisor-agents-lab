# How the agents are made, and how they talk

## 1. From a spec to a running agent

```mermaid
flowchart LR
  subgraph each["Written for each agent"]
    spec["agents/*.agent.yaml<br/>who it is"]
    exec["src/agents/.../executor.ts<br/>what it does"]
  end
  subgraph factory["Agent Factory: src/factory"]
    load["spec.ts<br/>merge and check"]
    card["card.ts<br/>build Agent Card"]
    reg["registry.ts<br/>name to code"]
    create["create.ts<br/>startAgents()"]
  end
  tmpl["agents/templates/*.yaml<br/>safe defaults"]
  agent(["Running agent<br/>card + A2A endpoint"])

  spec --> load
  tmpl --> load
  load --> card
  load -- "executor: triage" --> reg
  exec --> reg
  card --> create
  reg --> create
  create -- "adds tracing" --> agent
```

## 2. One report, from agent to agent over A2A

```mermaid
sequenceDiagram
  autonumber
  actor P as Person (Meera)
  participant C as Client<br/>src/a2a/client.ts
  participant S as Triage Supervisor<br/>:4310
  participant F as Fix Builder<br/>:4320
  participant N as Resident Notifier<br/>:4330

  C->>S: GET Agent Card
  S-->>C: name, skills, address
  C->>S: send message: report rev-0002
  S-->>C: task WORKING
  Note over S: triage() checks evidence and policy

  opt Money, eligibility or low confidence
    S-->>C: INPUT_REQUIRED (task paused)
    P->>C: approve, with a name
    C->>S: same taskId: approve, by Meera
  end

  Note over S,F: The supervisor is now the client
  S->>F: GET Agent Card
  F-->>S: name, skills, address
  S->>F: send message: decision + report
  F-->>S: task WORKING
  Note over F: citation, samples, sandbox, guardrails
  F-->>S: artifact change_request CR-0001
  F-->>S: INPUT_REQUIRED (change paused)

  S->>N: send message: decision
  N-->>S: artifact notice, COMPLETED
  S-->>C: artifact handoff, COMPLETED

  P->>C: approve CR-0001, with a name
  C->>F: same taskId: approve, by Meera
  Note over F: copies the approved files
  F-->>C: COMPLETED (change applied)
```
