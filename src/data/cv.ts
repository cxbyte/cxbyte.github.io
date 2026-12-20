// Public CV. Public facts only: no phone number, no internal system names or numbers.
// public/cv.pdf is generated from the same content; keep them in sync.
export const CV = {
  name: 'Andrey Petrov',
  headline: 'Senior Software Engineer · High-load distributed systems and infrastructure',
  location: 'Fremont, CA',
  summary:
    'Software engineer with over 20 years of experience designing and building large-scale distributed systems, real-time data processing and enterprise observability. I have built critical infrastructure for companies such as Tesla and T-Mobile, automated complex compliance processes, and worked on the reliability of a nationwide telecommunications network. Most of my work today is in Go, microservices and real-time monitoring, with a background in financial systems and scalable web applications.',
  skills: [
    { area: 'Languages and frameworks', items: 'Go, Python, Java, Node.js, PHP, JavaScript, React' },
    { area: 'Architecture', items: 'Distributed systems, microservices, system design, concurrency, API design (REST, gRPC, GraphQL), event-driven architecture' },
    { area: 'Data', items: 'PostgreSQL, MySQL, Oracle, MongoDB, Redis, Memcached, Elasticsearch, Sphinx, database migrations' },
    { area: 'Infrastructure and DevOps', items: 'Docker, Kubernetes, Helm, Terraform, CI/CD (GitLab, GitHub Actions, TeamCity), AWS, GCP' },
    { area: 'Observability', items: 'Splunk, Grafana, Prometheus, VictoriaMetrics, OpenTelemetry, Jaeger, Sentry, Kibana, Moira, Cisco Cloud Observability' },
    { area: 'Messaging and streaming', items: 'Kafka, RabbitMQ' },
    { area: 'Automation and AI', items: 'n8n, LLM integration, unit, integration and end-to-end testing' },
    { area: 'Ways of working', items: 'Technical leadership, performance tuning, data migration, code review culture, Agile (Scrum, Kanban)' },
  ],
  experience: [
    {
      company: 'Tesla, Inc.',
      place: 'Fremont, CA',
      title: 'Senior Software Engineer, Supply Chain',
      period: 'March 2026 – Present',
      points: [
        'Design and build backend services in Go for supply chain compliance.',
        'Took a system from architecture to full production rollout, with a focus on accuracy, reliability and performance.',
      ],
    },
    {
      company: 'T-Mobile',
      place: 'Remote',
      title: 'Senior Software Engineer, Monitoring and Observability',
      period: 'May 2024 – December 2025',
      points: [
        'Built and maintained the enterprise-wide internal monitoring framework for real-time health tracking of a nationwide telecommunications network.',
        'Developed high-availability alerting with instant failure notifications, supporting continuous service for millions of users.',
        'Designed dashboards and automated response workflows with Grafana, Splunk and OpenTelemetry.',
      ],
    },
    {
      company: 'Avito',
      place: 'Moscow, Russia',
      title: 'Senior Software Engineer, Customer Service Operations',
      period: 'December 2014 – March 2025',
      points: [
        'Architected an internal support system that brings together email, telephony and live chat for one of the largest online classifieds platforms (30M+ monthly users).',
        'Implemented routing engines and bots for high-frequency user requests, reducing operational load through backend automation.',
        'Optimized high-load microservices in Go and Python for stability during traffic peaks.',
      ],
    },
    {
      company: 'Russian Standard Bank and BTA Bank',
      place: 'Moscow, Russia',
      title: 'Software Engineer',
      period: '2007 – 2014',
      points: [
        'Built and optimized high-availability backend services for core banking systems, processing millions of financial transactions securely.',
        'Developed software modules under strict banking regulations, with a focus on security and data integrity.',
        'Improved the throughput of transaction processing engines with scalable architectural patterns.',
      ],
    },
  ],
  education: [
    {
      degree: 'Master of Science in Automated Design System Engineering',
      school: 'Krasnoyarsk State Technical University',
      note: 'Evaluated by World Education Services (WES) as equivalent to a U.S. Master’s degree.',
    },
  ],
};
