// What a Mermaid engine has to get right to be usable here. Nothing in this file
// is specific to mermaid.js, so a replacement is held to the same list.

export interface Diagram {
  name: string;
  source: string;
  /** Text that must be in the rendered diagram; a missing node loses its label. */
  labels: Array<string>;
}

const range = (length: number) => Array.from({ length }, (_, i) => i);

/** Every node of one layer connects to every node of the next. */
const layeredFlowchart = (layers: number, width: number): Diagram => {
  const edges = range(layers - 1).flatMap((layer) =>
    range(width).flatMap((from) =>
      range(width).map(
        (to) =>
          `  L${layer}N${from}[Task ${layer}.${from}] --> L${layer + 1}N${to}[Task ${layer + 1}.${to}]`,
      ),
    ),
  );

  return {
    name: `flowchart, ${layers}x${width} dense layers`,
    source: `flowchart LR\n${edges.join("\n")}`,
    labels: range(layers).flatMap((layer) =>
      range(width).map((node) => `Task ${layer}.${node}`),
    ),
  };
};

/** A chain whose nodes also link back to earlier ones. */
const feedbackFlowchart = (nodes: number): Diagram => ({
  name: `flowchart, ${nodes} nodes with back edges`,
  source: [
    "flowchart TD",
    ...range(nodes - 1).map((i) => `  S${i}[Step ${i}] --> S${i + 1}`),
    `  S${nodes - 1}[Step ${nodes - 1}]`,
    ...range(nodes)
      .filter((i) => i >= 5 && i % 3 === 0)
      .map((i) => `  S${i} -->|retry ${i}| S${i - 5}`),
  ].join("\n"),
  labels: range(nodes).map((i) => `Step ${i}`),
});

export const DIAGRAMS: Array<Diagram> = [
  {
    name: "flowchart, small",
    source: `graph TD
    A[Start] --> B{Is it working?}
    B -->|Yes| C[Great!]
    B -->|No| D[Debug]
    D --> B
    C --> E[End]`,
    labels: ["Start", "Is it working?", "Yes", "Great!", "No", "Debug", "End"],
  },
  {
    name: "flowchart, apostrophe in a label",
    source: `flowchart LR
    A[don't stop] --> B[ok]
    B --> C[end of line]`,
    labels: ["don't stop", "ok", "end of line"],
  },
  {
    name: "flowchart, chain with a labeled edge",
    source: `flowchart LR
    A[first] -- yes --> B[second] --> C[third]
    C --> D[fourth] -->|no| E[fifth]`,
    labels: ["first", "yes", "second", "third", "fourth", "no", "fifth"],
  },
  {
    name: "flowchart, dashes in ids",
    source: `flowchart LR
    api-gateway[Gateway] --> user-service[Users]
    user-service --> link[Link]`,
    labels: ["Gateway", "Users", "Link"],
  },
  {
    name: "flowchart, nested subgraphs and styles",
    source: `flowchart TB
    subgraph cloud [Cloud]
      subgraph web [Frontend]
        A([React app]) --> B[/API client/]
      end
      subgraph core [Backend]
        C[[Server]] --> D[(Postgres)]
      end
    end
    B -.-> C
    C ==> E((Queue))
    classDef hot fill:#f9f,stroke:#333
    class C hot
    style E fill:#bbf`,
    labels: [
      "Cloud",
      "Frontend",
      "Backend",
      "React app",
      "API client",
      "Server",
      "Postgres",
      "Queue",
    ],
  },
  {
    name: "flowchart, wide characters",
    source: `flowchart LR
    A[日本語のラベル] --> B[Übergröße]
    B --> C[emoji 🔥 label]`,
    labels: ["日本語のラベル", "Übergröße", "emoji 🔥 label"],
  },
  {
    name: "flowchart, HTML in labels",
    source: `flowchart LR
    A["first line<br/>second line"] --> B["<b>bold</b> and <i>italic</i>"]
    B --> C["\`**strong** markdown\`"]`,
    labels: ["first line", "second line", "bold", "italic", "strong"],
  },
  {
    name: "flowchart, links to itself and back",
    source: `flowchart TD
    Q[Queue] --> P{Priority}
    P -->|urgent| A[Worker A]
    P -->|normal| B[Worker B]
    A -->|retry| A
    B -->|backoff| B
    A -->|handoff| B
    B -->|return| A
    A -->|requeue| Q`,
    labels: [
      "Queue",
      "Priority",
      "urgent",
      "normal",
      "Worker A",
      "Worker B",
      "retry",
      "backoff",
      "handoff",
      "return",
      "requeue",
    ],
  },
  layeredFlowchart(4, 5),
  layeredFlowchart(5, 7),
  feedbackFlowchart(40),
  {
    name: "sequence",
    source: `sequenceDiagram
    participant Client
    participant Server
    participant Database
    Client->>Server: Request data
    loop Every minute
      Server->>Database: Query
      Database-->>Server: Results
    end
    Note over Client,Server: Cached for a while
    alt found
      Server-->>Client: Response
    else missing
      Server-->>Client: Not here
    end`,
    labels: [
      "Client",
      "Server",
      "Database",
      "Request data",
      "Every minute",
      "Query",
      "Results",
      "Cached for a while",
      "found",
      "Response",
      "missing",
      "Not here",
    ],
  },
  {
    name: "class",
    source: `classDiagram
    class Animal {
      +String name
      +eat() void
    }
    class Duck {
      +swim() void
    }
    Animal <|-- Duck : extends
    Animal "1" --> "many" Leg : has`,
    labels: ["Animal", "eat()", "Duck", "swim()", "extends", "Leg", "many"],
  },
  {
    name: "state",
    source: `stateDiagram-v2
    [*] --> Idle
    Idle --> Running : start
    state Running {
      [*] --> Warmup
      Warmup --> Steady : ready
    }
    Running --> [*] : stop`,
    labels: ["Idle", "Running", "start", "Warmup", "Steady", "ready", "stop"],
  },
  {
    name: "entity relationship",
    source: `erDiagram
    CUSTOMER ||--o{ INVOICE : places
    INVOICE ||--|{ LINE : contains
    CUSTOMER {
      string name
      string email
    }`,
    labels: ["CUSTOMER", "INVOICE", "LINE", "places", "contains", "email"],
  },
  {
    name: "gantt",
    source: `gantt
    title Project Timeline
    dateFormat YYYY-MM-DD
    section Planning
    Requirements :a1, 2024-01-01, 7d
    Design       :a2, after a1, 5d
    section Development
    Backend      :b1, after a2, 14d
    Frontend     :b2, 2024-01-20, 14d`,
    labels: [
      "Project Timeline",
      "Planning",
      "Requirements",
      "Design",
      "Development",
      "Backend",
      "Frontend",
    ],
  },
  {
    name: "pie",
    source: `pie title Pets
    "Dogs" : 386
    "Cats" : 85
    "Rats" : 15`,
    labels: ["Pets", "Dogs", "Cats", "Rats"],
  },
  {
    name: "git graph",
    source: `gitGraph
    commit id: "init"
    branch develop
    commit id: "feature"
    checkout main
    merge develop tag: "v1.0"`,
    labels: ["init", "develop", "feature", "main", "v1.0"],
  },
  {
    name: "mindmap",
    source: `mindmap
  root((Project))
    Goals
      Speed
      Size
    Risks
      Fidelity`,
    labels: ["Project", "Goals", "Speed", "Size", "Risks", "Fidelity"],
  },
  {
    name: "timeline",
    source: `timeline
    title Releases
    2024 : First release
    2025 : Second release : Rewrite`,
    labels: ["Releases", "2024", "First release", "Second release", "Rewrite"],
  },
  {
    name: "journey",
    source: `journey
    title My day
    section Work
      Make tea: 5: Me
      Do work: 1: Me, Cat`,
    labels: ["My day", "Work", "Make tea", "Do work", "Cat"],
  },
  {
    name: "block",
    source: `block-beta
    columns 3
    web["Web client"] space api["API server"]
    web --> api
    db[("Database")]`,
    labels: ["Web client", "API server", "Database"],
  },
  {
    name: "C4",
    source: `C4Context
    title Inventory
    Person(user, "Customer")
    System(shop, "Web shop")
    Rel(user, shop, "Places orders")`,
    labels: ["Inventory", "Customer", "Web shop", "Places orders"],
  },
  {
    name: "XY chart",
    source: `xychart-beta
    title "Revenue"
    x-axis [jan, feb, mar]
    y-axis "Dollars" 0 --> 100
    bar [20, 50, 80]
    line [25, 45, 90]`,
    labels: ["Revenue", "jan", "feb", "mar", "Dollars"],
  },
  {
    name: "quadrant chart",
    source: `quadrantChart
    title Campaigns
    x-axis Low reach --> High reach
    y-axis Low cost --> High cost
    quadrant-1 Expand
    quadrant-2 Promote
    quadrant-3 Rethink
    quadrant-4 Improve
    Newsletter: [0.3, 0.6]`,
    labels: ["Campaigns", "Low reach", "High cost", "Expand", "Newsletter"],
  },
  {
    name: "radar",
    source: `radar-beta
    title Skills
    axis speed["Speed"], size["Size"], safety["Safety"]
    curve now["Today"]{3, 2, 4}`,
    labels: ["Skills", "Speed", "Size", "Safety", "Today"],
  },
  {
    name: "treemap",
    source: `treemap-beta
    "Budget"
        "Salaries": 60
        "Hardware": 25`,
    labels: ["Budget", "Salaries", "Hardware"],
  },
  {
    name: "sankey",
    source: `sankey-beta
    Coal,Electricity,30
    Solar,Electricity,20
    Electricity,Homes,50`,
    labels: ["Coal", "Electricity", "Solar", "Homes"],
  },
  {
    name: "packet",
    source: `packet-beta
    0-15: "Source port"
    16-31: "Target port"`,
    labels: ["Source port", "Target port"],
  },
  {
    name: "kanban",
    source: `kanban
    todo[To do]
      docs[Write docs]
    done[Done]
      ship[Ship it]`,
    labels: ["To do", "Write docs", "Done", "Ship it"],
  },
  {
    name: "requirement",
    source: `requirementDiagram
    requirement login {
      id: 1
      text: Users can sign in
      risk: high
      verifymethod: test
    }
    element form {
      type: page
    }
    form - satisfies -> login`,
    labels: ["login", "Users can sign in", "form", "satisfies"],
  },
  {
    name: "architecture",
    source: `architecture-beta
    group cloud(cloud)[Cloud]
    service web(server)[Web] in cloud
    service db(database)[Storage] in cloud
    web:R --> L:db`,
    labels: ["Cloud", "Web", "Storage"],
  },
];

export interface Attack {
  name: string;
  source: string;
}

/**
 * Diagrams that try to run a script once their SVG is in the page. An engine
 * passes by neutralizing them or by refusing to render them.
 */
export const ATTACKS: Array<Attack> = [
  {
    name: "HTML in a label",
    source: `flowchart LR
    A["<img src=x onerror=attacked()>"] --> B`,
  },
  {
    name: "markup in a style value",
    source: `flowchart LR
    A[Plan] --> B[Ship]
    style A fill:#f9f"/><image href="x" onerror="attacked()"/><x a="`,
  },
  {
    name: "markup in a classDef value",
    source: `flowchart LR
    A[Plan] --> B[Ship]
    classDef hot fill:#f9f"/><image href="x" onerror="attacked()"/><x a="
    class A hot`,
  },
  {
    name: "HTML in a sequence message",
    source: `sequenceDiagram
    Alice->>Bob: <img src=x onerror=attacked()>`,
  },
  {
    name: "markup in a state's classDef value",
    source: `stateDiagram-v2
    [*] --> Idle
    classDef hot fill:#f9f"/><image href="x" onerror="attacked()"/><x a="
    class Idle hot`,
  },
  {
    name: "javascript: link",
    source: `flowchart LR
    A[Plan] --> B[Ship]
    click A href "javascript:attacked()"`,
  },
  // The errors for these quote the source.
  {
    name: "HTML in an unknown type of diagram",
    source: "<img src=x onerror=attacked()>",
  },
  {
    name: "HTML in a syntax error",
    source: `pie
    "Dogs" : "<img src=x onerror=attacked()>"`,
  },
];
