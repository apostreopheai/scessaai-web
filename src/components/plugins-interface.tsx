"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { backendRequest } from "@/lib/backend-api";

const SIDEBAR_SVG = <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[19px] w-[19px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3.5" y="4" width="17" height="16" rx="2.2" /><path d="M9 4v16" /></svg>;

type LegacyPluginCategory =
  | "Productivity" | "Creativity" | "Developer Tools" | "Business & Operations"
  | "Data & Analytics" | "Communication" | "Education & Research" | "Security"
  | "Finance" | "Healthcare" | "Travel" | "Entertainment" | "Other";

type DirectoryCategory =
  | "AI & Machine Learning"
  | "Business & Operations"
  | "Communication & Collaboration"
  | "Customer Support"
  | "Data & Analytics"
  | "Design & Creativity"
  | "Developer Tools"
  | "DevOps & Cloud"
  | "Education & Learning"
  | "Finance & Accounting"
  | "Food & Delivery"
  | "Government & Public Services"
  | "Health & Fitness"
  | "HR & Recruiting"
  | "Legal & Compliance"
  | "Lifestyle"
  | "Marketing"
  | "Media & Entertainment"
  | "Productivity & Project Management"
  | "Real Estate & Property"
  | "Research & Science"
  | "Sales & CRM"
  | "Security & Privacy"
  | "Shopping & Commerce"
  | "Travel & Mobility"
  | "Writing & Translation"
  | "Other";

type IntegrationType = "app" | "mcp" | "custom";
type Transport = "streamable-http" | "sse";

function normalizeSearchText(value: string): string {
  const normalized = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

  // Common spelling correction: accept "calender" when searching for Calendar apps.
  const searchAliases: Record<string, string> = {
    calender: "calendar",
  };

  return normalized
    .split(/\s+/)
    .map((term) => searchAliases[term] || term)
    .join(" ");
}


interface PluginAppEntry {
  id: string;
  name: string;
  description?: string;
  logoUrl?: string;
  websiteUrl?: string;
}

interface PluginItem {
  id: string;
  name: string;
  description: string;
  category: LegacyPluginCategory | DirectoryCategory;
  logoUrl?: string;
  logoSource?: string;
  logoSlug?: string;
  domain?: string;
  homepageUrl?: string;
  source?: string;
  sourceUrl?: string;
  publisherName?: string;
  about?: string;
  uses?: string[];
  howToUse?: string[];
  examplePrompts?: string[];
  capabilities?: string[];
  apps?: PluginAppEntry[];
  screenshots?: string[];
  version?: string;
  categories?: string[];
  privacyPolicyUrl?: string;
  termsOfServiceUrl?: string;
  documentationUrl?: string;
  supportUrl?: string;
  integrationStatus?: string;
  permissions?: string[];
  integrationType?: IntegrationType;
  endpointUrl?: string;
  transport?: Transport;
  /** Platform-wide installation total supplied by the catalogue API. */
  globalInstallCount?: number;
}

function matchesPluginSearch(plugin: PluginItem, query: string): boolean {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return true;

  const searchableValues = [
    plugin.id,
    plugin.name,
    plugin.description,
    plugin.category,
    plugin.publisherName,
    plugin.domain,
    plugin.homepageUrl,
    plugin.source,
    plugin.sourceUrl,
    plugin.integrationStatus,
    plugin.integrationType,
    plugin.endpointUrl,
    plugin.transport,
    plugin.logoSource,
    plugin.about,
    plugin.version,
    ...(plugin.categories ?? []),
    ...(plugin.permissions ?? []),
    ...(plugin.uses ?? []),
    ...(plugin.howToUse ?? []),
    ...(plugin.examplePrompts ?? []),
    ...(plugin.capabilities ?? []),
    ...(plugin.apps ?? []).flatMap((app) => [app.name, app.description, app.websiteUrl]),
  ];

  const searchableText = normalizeSearchText(
    searchableValues.filter((value): value is string => typeof value === "string").join(" "),
  );

  // Every search term must match at least one part of the plugin metadata.
  // normalizeSearchText also handles common aliases such as "calender" → "calendar".
  return normalizedQuery
    .split(/\s+/)
    .filter(Boolean)
    .every((term) => searchableText.includes(term));
}

interface CatalogResponse {
  success?: boolean;
  plugins?: unknown[];
  nextCursor?: string | null;
  error?: string;
}
interface InstalledPluginRecord {
  id: string;
  pluginId?: string;
  installed?: boolean;
  connected?: boolean;
}
interface InstalledPluginsResponse {
  success?: boolean;
  plugins?: InstalledPluginRecord[];
}
interface InstalledPluginUpdateResponse {
  success?: boolean;
  installed?: boolean;
  connected?: boolean;
  pluginId?: string;
}
interface PluginsInterfaceProps {
  onBack?: () => void;
  onOpenSidebar?: () => void;
  onPluginAction?: (pluginId: string, action: "add" | "remove") => void;
}
interface CustomMcpServer {
  id: string;
  name: string;
  endpointUrl: string;
  transport: Transport;
  createdAt: number;
}

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:4000";
const CUSTOM_PLUGINS_KEY = "Scessa-custom-plugins";
const MCP_SERVERS_KEY = "Scessa-mcp-servers";
const DIRECTORY_PAGE_SIZE = 100;

// Editorially curated recommendations. These are Scessa Featured picks,
// not a claimed popularity ranking.
const FEATURED_PLUGIN_IDS = [
  "gmail",
  "google-drive",
  "google-calendar",
  "notion",
  "canva",
  "figma",
  "github",
  "slack",
  "linear",
  "microsoft-teams",
  "dropbox",
  "asana",
  "vercel",
  "supabase",
  "shopify",
  "zendesk",
  "intercom",
  "deepl",
  "grammarly",
] as const;

const FEATURED_INITIAL_COUNT = 8;

const categories: DirectoryCategory[] = [
  "AI & Machine Learning",
  "Business & Operations",
  "Communication & Collaboration",
  "Customer Support",
  "Data & Analytics",
  "Design & Creativity",
  "Developer Tools",
  "DevOps & Cloud",
  "Education & Learning",
  "Finance & Accounting",
  "Food & Delivery",
  "Government & Public Services",
  "Health & Fitness",
  "HR & Recruiting",
  "Legal & Compliance",
  "Lifestyle",
  "Marketing",
  "Media & Entertainment",
  "Productivity & Project Management",
  "Real Estate & Property",
  "Research & Science",
  "Sales & CRM",
  "Security & Privacy",
  "Shopping & Commerce",
  "Travel & Mobility",
  "Writing & Translation",
  "Other",
];

// The current catalogue API still stores the original 13 category labels.
// This adapter keeps the approved 27-category UI compatible with the existing API.
const legacyCategories: LegacyPluginCategory[] = [
  "Productivity", "Creativity", "Developer Tools", "Business & Operations",
  "Data & Analytics", "Communication", "Education & Research", "Security",
  "Finance", "Healthcare", "Travel", "Entertainment", "Other",
];

const categoryDescriptions: Record<DirectoryCategory, string> = {
  "AI & Machine Learning": "Discover AI models, intelligent agents and machine-learning tools.",
  "Business & Operations": "Explore tools for running day-to-day business workflows and operations.",
  "Communication & Collaboration": "Bring conversations, meetings and team collaboration together.",
  "Customer Support": "Find customer service, help-desk and support workflow integrations.",
  "Data & Analytics": "Work with databases, dashboards, reporting and business intelligence.",
  "Design & Creativity": "Create visual content, prototypes, presentations and creative work.",
  "Developer Tools": "Explore coding, APIs, databases and software-development tools.",
  "DevOps & Cloud": "Manage cloud infrastructure, deployments and development operations.",
  "Education & Learning": "Discover learning platforms, educational resources and study tools.",
  "Finance & Accounting": "Manage financial information, accounting and payment workflows.",
  "Food & Delivery": "Explore food services, restaurants and delivery integrations.",
  "Government & Public Services": "Find public-sector information and government service tools.",
  "Health & Fitness": "Explore health, wellness, fitness and personal activity tools.",
  "HR & Recruiting": "Support hiring, recruiting, employee and workforce workflows.",
  "Legal & Compliance": "Work with legal information, governance and compliance tools.",
  "Lifestyle": "Discover tools for everyday activities and personal interests.",
  "Marketing": "Plan campaigns, manage audiences and understand marketing performance.",
  "Media & Entertainment": "Explore music, video, podcasts, games and entertainment services.",
  "Productivity & Project Management": "Organise tasks, documents, schedules and projects.",
  "Real Estate & Property": "Explore property listings, real-estate data and housing services.",
  "Research & Science": "Discover scientific literature, research data and specialist tools.",
  "Sales & CRM": "Manage leads, customer relationships and sales workflows.",
  "Security & Privacy": "Explore security, privacy, risk and protection tools.",
  "Shopping & Commerce": "Discover online stores, product catalogues and commerce services.",
  "Travel & Mobility": "Explore flights, accommodation, routes and mobility services.",
  "Writing & Translation": "Find writing, editing, language and translation tools.",
  "Other": "Explore integrations that do not fit another directory category.",
};

const categoryApiCompatibility: Record<DirectoryCategory, LegacyPluginCategory> = {
  "AI & Machine Learning": "Other",
  "Business & Operations": "Business & Operations",
  "Communication & Collaboration": "Communication",
  "Customer Support": "Communication",
  "Data & Analytics": "Data & Analytics",
  "Design & Creativity": "Creativity",
  "Developer Tools": "Developer Tools",
  "DevOps & Cloud": "Developer Tools",
  "Education & Learning": "Education & Research",
  "Finance & Accounting": "Finance",
  "Food & Delivery": "Other",
  "Government & Public Services": "Other",
  "Health & Fitness": "Healthcare",
  "HR & Recruiting": "Other",
  "Legal & Compliance": "Security",
  "Lifestyle": "Other",
  "Marketing": "Business & Operations",
  "Media & Entertainment": "Entertainment",
  "Productivity & Project Management": "Productivity",
  "Real Estate & Property": "Other",
  "Research & Science": "Education & Research",
  "Sales & CRM": "Business & Operations",
  "Security & Privacy": "Security",
  "Shopping & Commerce": "Other",
  "Travel & Mobility": "Travel",
  "Writing & Translation": "Creativity",
  "Other": "Other",
};

// Local starter entries keep the marketplace useful before the live directory finishes loading.
const starterPlugins: PluginItem[] = [
  // Productivity
  { id: "gmail", name: "Gmail", description: "Read and manage Gmail.", category: "Productivity", logoSlug: "gmail", domain: "gmail.com" },
  { id: "google-drive", name: "Google Drive", description: "Work across Drive, Docs, Sheets and Slides.", category: "Productivity", logoSlug: "googledrive", domain: "drive.google.com" },
  { id: "google-calendar", name: "Google Calendar", description: "Manage Google Calendar events and schedules.", category: "Productivity", logoSlug: "googlecalendar", domain: "calendar.google.com" },
  { id: "notion", name: "Notion", description: "Notion docs and workflows for knowledge and projects.", category: "Productivity", logoSlug: "notion", domain: "notion.so" },
  { id: "granola", name: "Granola", description: "Add meeting context and searchable meeting notes.", category: "Productivity", logoSlug: "granola", domain: "granola.ai" },
  { id: "fireflies", name: "Fireflies", description: "Search meeting transcripts and conversation notes.", category: "Productivity", logoSlug: "fireflies", domain: "fireflies.ai" },
  { id: "outlook-calendar", name: "Outlook Calendar", description: "Manage Outlook schedules and calendar events.", category: "Productivity", logoSlug: "microsoftoutlook", domain: "outlook.office.com" },
  { id: "plaud", name: "Plaud", description: "Retrieve insights from your Plaud recordings.", category: "Productivity", logoSlug: "plaud", domain: "plaud.ai" },
  { id: "otter-ai", name: "Otter.ai", description: "Search meeting notes and transcripts.", category: "Productivity", logoSlug: "otter", domain: "otter.ai" },
  { id: "atlassian-rovo", name: "Atlassian Rovo", description: "Work with Jira, Confluence and Atlassian knowledge.", category: "Productivity", logoSlug: "atlassian", domain: "atlassian.com" },
  { id: "linear", name: "Linear", description: "Manage product issues and engineering projects.", category: "Productivity", logoSlug: "linear", domain: "linear.app" },
  { id: "monday", name: "monday.com", description: "Manage projects, boards and team workflows.", category: "Productivity", logoSlug: "mondaydotcom", domain: "monday.com" },
  { id: "outlook-email", name: "Outlook Email", description: "Find and triage Outlook inbox messages.", category: "Productivity", logoSlug: "microsoftoutlook", domain: "outlook.office.com" },
  { id: "microsoft-teams", name: "Microsoft Teams", description: "Look up chats, meetings and team messages.", category: "Productivity", logoSlug: "microsoftteams", domain: "teams.microsoft.com" },
  { id: "sharepoint", name: "SharePoint", description: "Search shared sites, files and documents.", category: "Productivity", logoSlug: "microsoftsharepoint", domain: "sharepoint.com" },
  { id: "dropbox", name: "Dropbox", description: "Find, create and work with stored files.", category: "Productivity", logoSlug: "dropbox", domain: "dropbox.com" },
  { id: "evernote", name: "Evernote", description: "Search and organise notes and saved information.", category: "Productivity", logoSlug: "evernote", domain: "evernote.com" },
  { id: "todoist", name: "Todoist", description: "Organise tasks, projects and due dates.", category: "Productivity", logoSlug: "todoist", domain: "todoist.com" },
  { id: "trello", name: "Trello", description: "Manage boards, cards and team tasks.", category: "Productivity", logoSlug: "trello", domain: "trello.com" },
  { id: "asana", name: "Asana", description: "Coordinate projects, tasks and team work.", category: "Productivity", logoSlug: "asana", domain: "asana.com" },
  { id: "clickup", name: "ClickUp", description: "Bring tasks, docs and project status together.", category: "Productivity", logoSlug: "clickup", domain: "clickup.com" },
  { id: "remote-desktop-commander", name: "Remote Desktop Commander", description: "Build and automate desktop workflows.", category: "Productivity", logoSlug: "windows", domain: "remotedesktopcommander.com" },
  // Creativity
  { id: "canva", name: "Canva", description: "Create, review and edit designs.", category: "Creativity", logoSlug: "canva", domain: "canva.com" },
  { id: "higgsfield", name: "Higgsfield", description: "Create images and videos with creative AI tools.", category: "Creativity", logoSlug: "higgsfield", domain: "higgsfield.ai" },
  { id: "product-design", name: "Product Design", description: "Explore product ideas and prototype concepts.", category: "Creativity", logoSlug: "figma", domain: "figma.com" },
  { id: "figma", name: "Figma", description: "Bring design files into design-to-code workflows.", category: "Creativity", logoSlug: "figma", domain: "figma.com" },
  { id: "magnific", name: "Magnific", description: "Create and enhance images and visual designs.", category: "Creativity", logoSlug: "magnific", domain: "magnific.ai" },
  { id: "heygen", name: "HeyGen", description: "Create AI-assisted videos and presentations.", category: "Creativity", logoSlug: "heygen", domain: "heygen.com" },
  { id: "mobbin", name: "Mobbin", description: "Explore real-world app and website design references.", category: "Creativity", logoSlug: "mobbin", domain: "mobbin.com" },
  { id: "runway", name: "Runway", description: "Create and edit videos with AI tools.", category: "Creativity", logoSlug: "runway", domain: "runwayml.com" },
  { id: "invideo", name: "invideo", description: "Create videos from ideas and scripts.", category: "Creativity", logoSlug: "invideo", domain: "invideo.io" },
  { id: "tldraw", name: "tldraw", description: "Draw diagrams and visualise ideas.", category: "Creativity", logoSlug: "tldraw", domain: "tldraw.com" },
  { id: "magicpath", name: "MagicPath", description: "Design interfaces and product concepts.", category: "Creativity", logoSlug: "magic", domain: "magicpath.ai" },
  { id: "superpowers", name: "Superpowers", description: "Add reusable development and creative workflows.", category: "Creativity", logoSlug: "superpowers", domain: "github.com" },
  { id: "adobe", name: "Adobe", description: "Design, combine and edit creative content.", category: "Creativity", logoSlug: "adobe", domain: "adobe.com" },
  { id: "webflow", name: "Webflow", description: "Manage and update Webflow sites.", category: "Creativity", logoSlug: "webflow", domain: "webflow.com" },
  // Developer tools
  { id: "github", name: "GitHub", description: "Triage pull requests, issues, CI and code workflows.", category: "Developer Tools", logoSlug: "github", domain: "github.com" },
  { id: "datadog", name: "Datadog (Preview)", description: "Search and act on observability data.", category: "Developer Tools", logoSlug: "datadog", domain: "datadoghq.com" },
  { id: "supabase", name: "Supabase", description: "Manage and query databases.", category: "Developer Tools", logoSlug: "supabase", domain: "supabase.com" },
  { id: "vercel", name: "Vercel", description: "Build and deploy web apps and agents.", category: "Developer Tools", logoSlug: "vercel", domain: "vercel.com" },
  { id: "exa", name: "Exa", description: "Web search for AI agents.", category: "Developer Tools", logoSlug: "exa", domain: "exa.ai" },
  { id: "neon-postgres", name: "Neon Postgres", description: "Manage serverless Postgres databases.", category: "Developer Tools", logoSlug: "neon", domain: "neon.tech" },
  { id: "devpost", name: "Devpost Hackathons", description: "Find hackathons and review project submissions.", category: "Developer Tools", logoSlug: "devpost", domain: "devpost.com" },
  { id: "context7", name: "Context7", description: "Find up-to-date software documentation.", category: "Developer Tools", logoSlug: "context7", domain: "context7.com" },
  { id: "base44", name: "Base44", description: "Build apps and workflows with AI tools.", category: "Developer Tools", logoSlug: "base44", domain: "base44.com" },
  { id: "gitlab", name: "GitLab", description: "Review code projects and merge requests.", category: "Developer Tools", logoSlug: "gitlab", domain: "gitlab.com" },
  { id: "bitbucket", name: "Bitbucket", description: "Work with repositories and code reviews.", category: "Developer Tools", logoSlug: "bitbucket", domain: "bitbucket.org" },
  { id: "jira", name: "Jira", description: "Track issues, sprints and project progress.", category: "Developer Tools", logoSlug: "jira", domain: "atlassian.com" },
  { id: "postman", name: "Postman", description: "Work with API collections and requests.", category: "Developer Tools", logoSlug: "postman", domain: "postman.com" },
  { id: "firecrawl", name: "Firecrawl", description: "Search and access website data for projects.", category: "Developer Tools", logoSlug: "firecrawl", domain: "firecrawl.dev" },
  { id: "render", name: "Render", description: "Review and manage cloud application resources.", category: "Developer Tools", logoSlug: "render", domain: "render.com" },
  { id: "parallel-search", name: "Parallel Search", description: "Search the web for AI workflows.", category: "Developer Tools", logoSlug: "parallel", domain: "parallel.ai" },
  { id: "posthog", name: "PostHog", description: "Analyse product data and app usage.", category: "Developer Tools", logoSlug: "posthog", domain: "posthog.com" },
  // Business & operations
  { id: "shopify", name: "Shopify", description: "Build and manage online stores.", category: "Business & Operations", logoSlug: "shopify", domain: "shopify.com" },
  { id: "zoho-crm", name: "Zoho CRM", description: "Automate sales operations and customer workflows.", category: "Business & Operations", logoSlug: "zoho", domain: "zoho.com" },
  { id: "hubspot", name: "HubSpot", description: "Turn customer insights into business actions.", category: "Business & Operations", logoSlug: "hubspot", domain: "hubspot.com" },
  { id: "apollo", name: "Apollo.io", description: "Find business contacts and company information.", category: "Business & Operations", logoSlug: "apollo", domain: "apollo.io" },
  { id: "zoominfo", name: "ZoomInfo", description: "Explore business information and company data.", category: "Business & Operations", logoSlug: "zoominfo", domain: "zoominfo.com" },
  { id: "attio", name: "Attio", description: "Work with customer and relationship records.", category: "Business & Operations", logoSlug: "attio", domain: "attio.com" },
  { id: "metricool", name: "Metricool", description: "Analyse and schedule social posts.", category: "Business & Operations", logoSlug: "metricool", domain: "metricool.com" },
  { id: "klaviyo", name: "Klaviyo", description: "Understand marketing performance and customer activity.", category: "Business & Operations", logoSlug: "klaviyo", domain: "klaviyo.com" },
  { id: "stripe", name: "Stripe", description: "Review payment and business information.", category: "Business & Operations", logoSlug: "stripe", domain: "stripe.com" },
  { id: "wix", name: "Wix", description: "Manage website and online business content.", category: "Business & Operations", logoSlug: "wix", domain: "wix.com" },
  { id: "wpvibe", name: "WPVibe", description: "Work with WordPress site tools.", category: "Business & Operations", logoSlug: "wordpress", domain: "wpvibe.com" },
  // Data & analytics
  { id: "data-analytics", name: "Data Analytics", description: "Answer product and business questions with data.", category: "Data & Analytics", logoSlug: "openai", domain: "openai.com" },
  { id: "mixpanel", name: "Mixpanel", description: "Query and analyse product analytics.", category: "Data & Analytics", logoSlug: "mixpanel", domain: "mixpanel.com" },
  { id: "bigquery", name: "BigQuery", description: "Query and manage BigQuery data.", category: "Data & Analytics", logoSlug: "googlebigquery", domain: "cloud.google.com" },
  { id: "motherduck", name: "MotherDuck", description: "Get answers from your data.", category: "Data & Analytics", logoSlug: "motherduck", domain: "motherduck.com" },
  { id: "coupler", name: "Coupler.io", description: "Analyse data from connected business apps.", category: "Data & Analytics", logoSlug: "coupler", domain: "coupler.io" },
  { id: "hex", name: "Hex", description: "Explore data and collaborate on analytics.", category: "Data & Analytics", logoSlug: "hex", domain: "hex.tech" },
  { id: "mixpanel-headless", name: "Mixpanel Headless", description: "Use Mixpanel analytics in automated workflows.", category: "Data & Analytics", logoSlug: "mixpanel", domain: "mixpanel.com" },
  { id: "snowflake", name: "Snowflake", description: "Ask governed analytics questions about data.", category: "Data & Analytics", logoSlug: "snowflake", domain: "snowflake.com" },
  { id: "databricks-genie", name: "Databricks Genie", description: "Analyse lakehouse data and dashboards.", category: "Data & Analytics", logoSlug: "databricks", domain: "databricks.com" },
  { id: "clickhouse", name: "ClickHouse", description: "Explore ClickHouse Cloud data.", category: "Data & Analytics", logoSlug: "clickhouse", domain: "clickhouse.com" },
  // Communication
  { id: "superhuman-mail", name: "Superhuman Mail", description: "Work with email and calendar context.", category: "Communication", logoSlug: "superhuman", domain: "superhuman.com" },
  { id: "zoom", name: "Zoom", description: "Review meeting information and smart meeting insights.", category: "Communication", logoSlug: "zoom", domain: "zoom.us" },
  { id: "hostinger-mail", name: "Hostinger Mail", description: "Use your Hostinger Mail account.", category: "Communication", logoSlug: "hostinger", domain: "hostinger.com" },
  { id: "mailopoly", name: "Mailopoly Inbox", description: "Search and organise emails and messages.", category: "Communication", logoSlug: "mailopoly", domain: "mailopoly.com" },
  { id: "linkedin-headline", name: "LinkedIn Headline Rewriter", description: "Improve professional profile headline drafts.", category: "Communication", logoSlug: "linkedin", domain: "linkedin.com" },
  { id: "rhythm-ai", name: "Rhythm AI Personality Tuner", description: "Customise writing tone and communication style.", category: "Communication", logoSlug: "rhythm", domain: "rhythm.ai" },
  { id: "slack", name: "Slack", description: "Read and manage Slack conversations.", category: "Communication", logoSlug: "slack", domain: "slack.com" },
  // Education & research
  { id: "readwise", name: "Readwise", description: "Save, read, search and learn from highlights.", category: "Education & Research", logoSlug: "readwise", domain: "readwise.io" },
  { id: "acumen", name: "Acumen by Talarion", description: "Keep research context and information up to date.", category: "Education & Research", logoSlug: "acumen", domain: "talarion.com" },
  { id: "consensus", name: "Consensus", description: "Explore scientific research and papers.", category: "Education & Research", logoSlug: "consensus", domain: "consensus.app" },
  { id: "sider-scholar", name: "Sider Scholar", description: "Search scholarly papers and research.", category: "Education & Research", logoSlug: "sider", domain: "sider.ai" },
  { id: "elicit", name: "Elicit", description: "Search scientific literature and evidence.", category: "Education & Research", logoSlug: "elicit", domain: "elicit.com" },
  { id: "scispace", name: "SciSpace", description: "Explore science papers and academic sources.", category: "Education & Research", logoSlug: "scispace", domain: "typeset.io" },
  { id: "academic-writing-toolkit", name: "Academic Writing Toolkit", description: "Support academic writing and research organisation.", category: "Education & Research", logoSlug: "academia", domain: "openai.com" },
  { id: "scite", name: "Scite", description: "Explore scientific citations and research context.", category: "Education & Research", logoSlug: "scite", domain: "scite.ai" },
  { id: "undermind", name: "Undermind", description: "Find and read research papers.", category: "Education & Research", logoSlug: "undermind", domain: "undermind.ai" },
  { id: "nvidia-bionemo", name: "NVIDIA BioNeMo Agent Toolkit", description: "Explore tools and workflows for BioNeMo research.", category: "Education & Research", logoSlug: "nvidia", domain: "nvidia.com" },
  { id: "tamarind-bio", name: "Tamarind Bio", description: "Explore protein and molecular design tools.", category: "Education & Research", logoSlug: "tamarindbio", domain: "tamarind.bio" },
  { id: "boltz", name: "Boltz", description: "Explore molecular and protein structure research tools.", category: "Education & Research", logoSlug: "boltz", domain: "boltz.bio" },
  { id: "inductive-bio", name: "Inductive Bio", description: "Explore computational biology models.", category: "Education & Research", logoSlug: "inductivebio", domain: "inductive.bio" },
  { id: "biohub-esm", name: "Biohub ESM", description: "Understand proteins with ESM research tools.", category: "Education & Research", logoSlug: "chan-zuckerberg-initiative", domain: "biohub.org" },
  // Security
  { id: "codex-security", name: "Codex Security", description: "Scan a codebase for security risks.", category: "Security", logoSlug: "openai", domain: "openai.com" },
  { id: "malwarebytes", name: "Malwarebytes", description: "Check links, domains and devices for security concerns.", category: "Security", logoSlug: "malwarebytes", domain: "malwarebytes.com" },
  { id: "bitdefender", name: "Bitdefender", description: "Review URLs and online safety signals.", category: "Security", logoSlug: "bitdefender", domain: "bitdefender.com" },
  { id: "vanta", name: "Vanta", description: "Work with security compliance and trust information.", category: "Security", logoSlug: "vanta", domain: "vanta.com" },
  { id: "skill-risk-check", name: "Skill Risk Check", description: "Review plugin and skill risk information before installation.", category: "Security", logoSlug: "shieldcheck", domain: "openai.com" },
  { id: "ansvar-gateway", name: "Ansvar Gateway", description: "Explore legal, security and compliance information.", category: "Security", logoSlug: "ansvar", domain: "ansvar.com" },
  { id: "ajaxx-data-scrubber", name: "AJAXX Data Scrubber", description: "Review and scrub sensitive data in workflows.", category: "Security", logoSlug: "ajaxx", domain: "ajaxx.com" },
  { id: "minimus", name: "Minimus", description: "Explore software supply-chain security information.", category: "Security", logoSlug: "minimus", domain: "minimus.io" },
  // Travel
  { id: "skyscanner", name: "Skyscanner", description: "Search flight options and travel routes.", category: "Travel", logoSlug: "skyscanner", domain: "skyscanner.com" },
  { id: "trip-com", name: "Trip.com", description: "Explore travel and accommodation options.", category: "Travel", logoSlug: "tripdotcom", domain: "trip.com" },
  { id: "flight-network", name: "Flight Network", description: "Search flight options and routes.", category: "Travel", logoSlug: "flightnetwork", domain: "flightnetwork.com" },
  { id: "edreams", name: "eDreams", description: "Explore flight and hotel options.", category: "Travel", logoSlug: "edreams", domain: "edreams.com" },
  { id: "wikiloc", name: "Wikiloc", description: "Discover outdoor trails and routes.", category: "Travel", logoSlug: "wikiloc", domain: "wikiloc.com" },
  { id: "komoot", name: "komoot", description: "Discover outdoor routes and places.", category: "Travel", logoSlug: "komoot", domain: "komoot.com" },
  { id: "foreflight", name: "ForeFlight Mobile", description: "Explore aviation planning information.", category: "Travel", logoSlug: "foreflight", domain: "foreflight.com" },
  { id: "trivago", name: "trivago", description: "Compare hotel and accommodation options.", category: "Travel", logoSlug: "trivago", domain: "trivago.com" },
  // Entertainment
  { id: "podcast-app", name: "Podcast App", description: "Discover podcasts and podcast information.", category: "Entertainment", logoSlug: "applepodcasts", domain: "podcasts.apple.com" },
  { id: "chessy", name: "Chessy", description: "Play and learn chess with an interactive assistant.", category: "Entertainment", logoSlug: "lichess", domain: "chessy.gg" },
  { id: "shazam", name: "Shazam", description: "Identify songs and explore music information.", category: "Entertainment", logoSlug: "shazam", domain: "shazam.com" },
  { id: "flixor", name: "Flixor", description: "Explore movie and television recommendations.", category: "Entertainment", logoSlug: "imdb", domain: "flixor.ai" },
  { id: "smart-chess", name: "Smart Chess", description: "Explore chess learning and strategy tools.", category: "Entertainment", logoSlug: "chessdotcom", domain: "chess.com" },
  { id: "spotify", name: "Spotify", description: "Discover music and podcasts.", category: "Entertainment", logoSlug: "spotify", domain: "spotify.com" },
  { id: "background-music", name: "Background Music", description: "Explore background music for activities.", category: "Entertainment", logoSlug: "musicbrainz", domain: "openai.com" },
  { id: "caveman-mode", name: "Caveman Mode", description: "Try a playful simplified response style.", category: "Entertainment", logoSlug: "simpleicons", domain: "openai.com" },
  // Other
  { id: "indeed", name: "Indeed", description: "Search for jobs and career information.", category: "Other", logoSlug: "indeed", domain: "indeed.com" },
  { id: "linkedin", name: "LinkedIn", description: "Explore professional profiles and information.", category: "Other", logoSlug: "linkedin", domain: "linkedin.com" },
  { id: "idealista", name: "idealista", description: "Explore property listings and real-estate information.", category: "Other", logoSlug: "idealista", domain: "idealista.com" },
  { id: "shopee", name: "Shopee", description: "Explore products and shop listings.", category: "Other", logoSlug: "shopee", domain: "shopee.com" },
  { id: "etsy", name: "Etsy", description: "Explore handmade and creative goods.", category: "Other", logoSlug: "etsy", domain: "etsy.com" },
  { id: "steer-astro", name: "Steer Astro", description: "Explore astrology-themed content.", category: "Other", logoSlug: "astro", domain: "openai.com" },
  // Customer support — directory listings only; provider authentication is not active yet.
  { id: "zendesk", name: "Zendesk", description: "Manage customer support tickets, help-center content and service workflows.", category: "Customer Support", domain: "zendesk.com", homepageUrl: "https://www.zendesk.com/", sourceUrl: "https://developer.zendesk.com/api-reference/", publisherName: "Zendesk", integrationStatus: "directory-only", integrationType: "app" },
  { id: "intercom", name: "Intercom", description: "Manage customer support conversations, contacts and knowledge content.", category: "Customer Support", domain: "intercom.com", homepageUrl: "https://www.intercom.com/", sourceUrl: "https://developers.intercom.com/docs/references/rest-api/api.intercom.io", publisherName: "Intercom", integrationStatus: "directory-only", integrationType: "app" },
  { id: "freshdesk", name: "Freshdesk", description: "Handle customer service tickets, helpdesk contacts and support conversations.", category: "Customer Support", domain: "freshdesk.com", homepageUrl: "https://www.freshworks.com/freshdesk/", sourceUrl: "https://developers.freshdesk.com/api/", publisherName: "Freshworks", integrationStatus: "directory-only", integrationType: "app" },
  // Government & public services — official public-information/API directories.
  { id: "data-gov-in", name: "Open Government Data Platform India", description: "Discover Indian government datasets and available public data APIs.", category: "Government & Public Services", domain: "data.gov.in", homepageUrl: "https://www.data.gov.in/", sourceUrl: "https://www.data.gov.in/help", publisherName: "National Informatics Centre, Government of India", integrationStatus: "directory-only", integrationType: "app" },
  { id: "govinfo", name: "GovInfo", description: "Search official U.S. government publications, legislation and public documents.", category: "Government & Public Services", domain: "govinfo.gov", homepageUrl: "https://www.govinfo.gov/", sourceUrl: "https://www.govinfo.gov/developers", publisherName: "U.S. Government Publishing Office", integrationStatus: "directory-only", integrationType: "app" },
  { id: "api-data-gov", name: "api.data.gov", description: "Discover public APIs provided by U.S. federal government agencies.", category: "Government & Public Services", domain: "api.data.gov", homepageUrl: "https://api.data.gov/", sourceUrl: "https://api.data.gov/", publisherName: "General Services Administration", integrationStatus: "directory-only", integrationType: "app" },
  // Writing & translation — directory listings only; API credentials/runtime are not configured.
  { id: "deepl", name: "DeepL", description: "Translate text and documents between languages with DeepL services.", category: "Writing & Translation", domain: "deepl.com", homepageUrl: "https://www.deepl.com/", sourceUrl: "https://support.deepl.com/hc/en-us/articles/9773914250012-About-DeepL-API", publisherName: "DeepL SE", integrationStatus: "directory-only", integrationType: "app" },
  { id: "grammarly", name: "Grammarly", description: "Improve grammar, clarity, correctness and tone in written content.", category: "Writing & Translation", domain: "grammarly.com", homepageUrl: "https://www.grammarly.com/", sourceUrl: "https://developer.grammarly.com/", publisherName: "Grammarly", integrationStatus: "directory-only", integrationType: "app" },
  { id: "google-cloud-translation", name: "Google Cloud Translation", description: "Translate text and documents between languages using Google Cloud APIs.", category: "Writing & Translation", domain: "cloud.google.com", homepageUrl: "https://cloud.google.com/translate", sourceUrl: "https://docs.cloud.google.com/translate/docs", publisherName: "Google Cloud", integrationStatus: "directory-only", integrationType: "app" },
  // Additional category coverage. These are catalogue listings, not claims that OAuth/API connections are already enabled.
  { id: "hugging-face", name: "Hugging Face", description: "Explore machine-learning models, datasets and AI demos.", category: "AI & Machine Learning", domain: "huggingface.co", integrationStatus: "directory-only", integrationType: "app" },
  { id: "replicate", name: "Replicate", description: "Discover and run open-source machine-learning models through hosted APIs.", category: "AI & Machine Learning", domain: "replicate.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "openai-platform", name: "OpenAI Platform", description: "Explore AI models, APIs and developer resources.", category: "AI & Machine Learning", domain: "platform.openai.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "swiggy", name: "Swiggy", description: "Explore restaurant discovery and food delivery services.", category: "Food & Delivery", domain: "swiggy.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "zomato", name: "Zomato", description: "Discover restaurants, menus and dining information.", category: "Food & Delivery", domain: "zomato.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "ubereats", name: "Uber Eats", description: "Explore restaurant listings and food delivery options.", category: "Food & Delivery", domain: "ubereats.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "strava", name: "Strava", description: "Review activity, routes and fitness training data.", category: "Health & Fitness", domain: "strava.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "fitbit", name: "Fitbit", description: "Explore activity, sleep and wellness tracking information.", category: "Health & Fitness", domain: "fitbit.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "myfitnesspal", name: "MyFitnessPal", description: "Review nutrition and personal fitness tracking information.", category: "Health & Fitness", domain: "myfitnesspal.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "workday", name: "Workday", description: "Explore human resources, workforce and finance workflows.", category: "HR & Recruiting", domain: "workday.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "greenhouse", name: "Greenhouse", description: "Manage recruiting pipelines, candidates and hiring workflows.", category: "HR & Recruiting", domain: "greenhouse.io", integrationStatus: "directory-only", integrationType: "app" },
  { id: "lever", name: "Lever", description: "Organise candidate pipelines and recruiting operations.", category: "HR & Recruiting", domain: "lever.co", integrationStatus: "directory-only", integrationType: "app" },
  { id: "docusign", name: "DocuSign", description: "Manage electronic signatures and agreement workflows.", category: "Legal & Compliance", domain: "docusign.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "ironclad", name: "Ironclad", description: "Explore contract lifecycle and legal document workflows.", category: "Legal & Compliance", domain: "ironcladapp.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "clio", name: "Clio", description: "Organise legal practice, matters and client information.", category: "Legal & Compliance", domain: "clio.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "pinterest", name: "Pinterest", description: "Discover and organise ideas, inspiration and visual collections.", category: "Lifestyle", domain: "pinterest.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "goodreads", name: "Goodreads", description: "Track books, reading lists and literary recommendations.", category: "Lifestyle", domain: "goodreads.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "alltrails", name: "AllTrails", description: "Discover outdoor trails, hikes and local routes.", category: "Lifestyle", domain: "alltrails.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "zillow", name: "Zillow", description: "Explore property listings, home values and real-estate information.", category: "Real Estate & Property", domain: "zillow.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "realtor", name: "Realtor.com", description: "Search homes, rentals and property-market information.", category: "Real Estate & Property", domain: "realtor.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "housing-com", name: "Housing.com", description: "Explore Indian property listings and housing information.", category: "Real Estate & Property", domain: "housing.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "hubspot-marketing", name: "HubSpot Marketing Hub", description: "Plan marketing campaigns, email workflows and audience engagement.", category: "Marketing", domain: "hubspot.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "mailchimp", name: "Mailchimp", description: "Manage email marketing campaigns and audience lists.", category: "Marketing", domain: "mailchimp.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "buffer", name: "Buffer", description: "Plan and schedule social media content.", category: "Marketing", domain: "buffer.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "salesforce", name: "Salesforce", description: "Manage customer relationships, leads and sales pipelines.", category: "Sales & CRM", domain: "salesforce.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "pipedrive", name: "Pipedrive", description: "Track deals, sales activities and customer pipelines.", category: "Sales & CRM", domain: "pipedrive.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "close-crm", name: "Close", description: "Manage sales conversations, leads and customer follow-ups.", category: "Sales & CRM", domain: "close.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "docker", name: "Docker", description: "Explore containers, images and developer infrastructure workflows.", category: "DevOps & Cloud", domain: "docker.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "cloudflare", name: "Cloudflare", description: "Manage web performance, DNS, security and edge infrastructure.", category: "DevOps & Cloud", domain: "cloudflare.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "railway", name: "Railway", description: "Deploy and manage application infrastructure and services.", category: "DevOps & Cloud", domain: "railway.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "kaggle", name: "Kaggle", description: "Explore datasets, notebooks and data-science competitions.", category: "Research & Science", domain: "kaggle.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "arxiv", name: "arXiv", description: "Discover preprints and research papers across scientific fields.", category: "Research & Science", domain: "arxiv.org", integrationStatus: "directory-only", integrationType: "app" },
  { id: "pubmed", name: "PubMed", description: "Search biomedical literature and scientific publications.", category: "Research & Science", domain: "pubmed.ncbi.nlm.nih.gov", integrationStatus: "directory-only", integrationType: "app" },
  { id: "quickbooks", name: "QuickBooks", description: "Organise accounting records, invoices and business finances.", category: "Finance & Accounting", domain: "quickbooks.intuit.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "xero", name: "Xero", description: "Manage bookkeeping, invoices and accounting workflows.", category: "Finance & Accounting", domain: "xero.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "razorpay", name: "Razorpay", description: "Review payment operations and transaction information.", category: "Finance & Accounting", domain: "razorpay.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "plaid", name: "Plaid", description: "Connect financial data and account information through supported services.", category: "Finance & Accounting", domain: "plaid.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "internet-archive", name: "Internet Archive", description: "Explore a broad digital library of archived books, media and websites.", category: "Other", domain: "archive.org", integrationStatus: "directory-only", integrationType: "app" },
  { id: "product-hunt", name: "Product Hunt", description: "Discover newly launched digital products and technology services.", category: "Other", domain: "producthunt.com", integrationStatus: "directory-only", integrationType: "app" },
  { id: "wikimedia-commons", name: "Wikimedia Commons", description: "Explore freely licensed educational and reference media collections.", category: "Other", domain: "commons.wikimedia.org", integrationStatus: "directory-only", integrationType: "app" },
];

function mergePlugins(...groups: PluginItem[][]): PluginItem[] {
  const merged = new Map<string, PluginItem>();

  for (const plugin of groups.flat()) {
    const existing = merged.get(plugin.id);
    if (!existing) {
      merged.set(plugin.id, plugin);
      continue;
    }

    // A later catalogue page may omit optional fields. Keep previously
    // verified metadata instead of replacing it with undefined or empty values.
    const next: PluginItem = { ...existing };
    for (const [key, value] of Object.entries(plugin)) {
      if (value === undefined || value === null) continue;
      if (typeof value === "string" && value.trim() === "") continue;
      (next as unknown as Record<string, unknown>)[key] = value;
    }
    merged.set(plugin.id, next);
  }

  return Array.from(merged.values());
}
function getHostname(value: string): string | undefined {
  try { return new URL(value).hostname; } catch { return undefined; }
}
function makeSlug(value: string): string {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function getCategoryDomain(category: DirectoryCategory): string {
  return `/plugins/category/${makeSlug(category)}`;
}
function formatPluginName(pluginId: string): string {
  return pluginId
    .replace(/^(custom|mcp)-/, "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase()) || "Installed plugin";
}
function normalizeCategory(value: unknown): LegacyPluginCategory | DirectoryCategory {
  if (typeof value !== "string") return "Other";
  const normalized = normalizeSearchText(value.replace(/[_-]/g, " "));
  const canonical = categories.find((category) => normalizeSearchText(category) === normalized);
  if (canonical) return canonical;
  const direct = legacyCategories.find((category) => normalizeSearchText(category) === normalized);
  if (direct) return direct;
  if (/productivity|mail|calendar|document|office/.test(normalized)) return "Productivity";
  if (/creativity|creative|design|image|video/.test(normalized)) return "Creativity";
  if (/developer|development|engineering|dev tools|devtool|database|devops|code/.test(normalized)) return "Developer Tools";
  if (/business|operations|crm|sales|marketing|commerce/.test(normalized)) return "Business & Operations";
  if (/data|analytics|intelligence|bi /.test(normalized)) return "Data & Analytics";
  if (/communication|messaging|email|chat|social/.test(normalized)) return "Communication";
  if (/scientific|biomedical|molecular|protein|research/.test(normalized)) return "Education & Research";
  if (/education|academic|learning|science|paper|scholar/.test(normalized)) return "Education & Research";
  if (/security|compliance|risk|privacy/.test(normalized)) return "Security";
  if (/finance|accounting|invoice|payments|banking|budget|tax/.test(normalized)) return "Finance";
  if (/health|healthcare|fitness|wellness|medical/.test(normalized)) return "Healthcare";
  if (/travel|flight|hotel|maps|route/.test(normalized)) return "Travel";
  if (/entertainment|music|podcast|games|chess/.test(normalized)) return "Entertainment";
  return "Other";
}
function getDirectoryCategory(plugin: PluginItem): DirectoryCategory {
  const explicitDirectoryCategoryById: Record<string, DirectoryCategory> = {
    "hugging-face": "AI & Machine Learning", replicate: "AI & Machine Learning", "openai-platform": "AI & Machine Learning",
    swiggy: "Food & Delivery", zomato: "Food & Delivery", ubereats: "Food & Delivery",
    strava: "Health & Fitness", fitbit: "Health & Fitness", myfitnesspal: "Health & Fitness",
    workday: "HR & Recruiting", greenhouse: "HR & Recruiting", lever: "HR & Recruiting",
    docusign: "Legal & Compliance", ironclad: "Legal & Compliance", clio: "Legal & Compliance",
    pinterest: "Lifestyle", goodreads: "Lifestyle", alltrails: "Lifestyle",
    zillow: "Real Estate & Property", realtor: "Real Estate & Property", "housing-com": "Real Estate & Property",
    "hubspot-marketing": "Marketing", mailchimp: "Marketing", buffer: "Marketing",
    salesforce: "Sales & CRM", pipedrive: "Sales & CRM", "close-crm": "Sales & CRM",
    docker: "DevOps & Cloud", cloudflare: "DevOps & Cloud", railway: "DevOps & Cloud",
    kaggle: "Research & Science", arxiv: "Research & Science", pubmed: "Research & Science",
    quickbooks: "Finance & Accounting", xero: "Finance & Accounting", razorpay: "Finance & Accounting", plaid: "Finance & Accounting",
    "internet-archive": "Other", "product-hunt": "Other", "wikimedia-commons": "Other",
  };
  const explicitCategory = explicitDirectoryCategoryById[plugin.id];
  if (explicitCategory) return explicitCategory;
  const rawCategory = plugin.category as string;
  const text = normalizeSearchText([
    plugin.name,
    plugin.description,
    plugin.publisherName,
    plugin.domain,
    plugin.homepageUrl,
    rawCategory,
  ].filter(Boolean).join(" "));

  // Assign narrower categories before falling back to the legacy catalogue bucket.
  if (/food|delivery|restaurant|cafe|grocery|meal|swiggy|zomato/.test(text)) return "Food & Delivery";
  if (/government|public service|\.gov\b|civic service/.test(text)) return "Government & Public Services";
  if (/customer support|help desk|helpdesk|customer service|support ticket/.test(text)) return "Customer Support";
  if (/communication|collaboration|messaging|email inbox|email management|team chat|team messages|video conferencing/.test(text)) return "Communication & Collaboration";
  if (/finance|accounting|invoice|payments|banking|budget|tax|bookkeeping|payroll|wealth management|trading platform/.test(text)) return "Finance & Accounting";
  if (/personal interest|lifestyle|daily life|wellbeing|astrology/.test(text)) return "Lifestyle";
  if (/health|fitness|wellness|medical|healthkit|oura|withings|garmin health/.test(text) || rawCategory === "Healthcare") return "Health & Fitness";
  if (/recruit|hiring|human resources|\bhr\b|job search|career|resume|indeed/.test(text)) return "HR & Recruiting";
  if (/legal|law firm|compliance|regulatory|contract management|governance/.test(text)) return "Legal & Compliance";
  if (/real estate|property listing|property management|housing|idealista/.test(text)) return "Real Estate & Property";
  if (/shopping|e commerce|ecommerce|online store|marketplace|shopee|etsy|shopify/.test(text)) return "Shopping & Commerce";
  if (/translation|translator|writing assistant|grammar|proofread|copywriting|language learning/.test(text)) return "Writing & Translation";
  if (/scientific|molecular|protein|research paper|scholarly|academic research|citation/.test(text)) return "Research & Science";
  if (/education|learning platform|course|classroom|teaching|tutorial|school|student/.test(text)) return "Education & Learning";
  if (/marketing|campaign|email marketing|social media management|ad campaign/.test(text)) return "Marketing";
  if (/sales pipeline|lead generation|customer relationship|\bcrm\b|sales workflow/.test(text)) return "Sales & CRM";
  if (/cloud infrastructure|cloud hosting|deployment|continuous integration|\bdevops\b|serverless|observability/.test(text)) return "DevOps & Cloud";
  if (/machine learning|artificial intelligence|\bai model|large language model|\bllm\b|generative ai|ai agent/.test(text)) return "AI & Machine Learning";

  // Preserve explicit canonical category values from newer catalogue providers.
  if (categories.includes(rawCategory as DirectoryCategory)) return rawCategory as DirectoryCategory;

  switch (rawCategory as LegacyPluginCategory) {
    case "Productivity": return "Productivity & Project Management";
    case "Creativity": return "Design & Creativity";
    case "Developer Tools": return "Developer Tools";
    case "Business & Operations": return "Business & Operations";
    case "Data & Analytics": return "Data & Analytics";
    case "Communication": return "Communication & Collaboration";
    case "Education & Research": return "Research & Science";
    case "Security": return "Security & Privacy";
    case "Finance": return "Finance & Accounting";
    case "Healthcare": return "Health & Fitness";
    case "Travel": return "Travel & Mobility";
    case "Entertainment": return "Media & Entertainment";
    default: return "Other";
  }
}

function getApiCategoryForDirectoryCategory(category: DirectoryCategory): LegacyPluginCategory {
  return categoryApiCompatibility[category];
}

function normalizeExternalUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

function normalizeStringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const values = value
    .map((entry) => typeof entry === "string" ? entry.trim() : "")
    .filter(Boolean);
  return values.length ? Array.from(new Set(values)) : undefined;
}

function normalizeUrlList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const urls = value.map((entry) => {
    if (typeof entry === "string") return normalizeExternalUrl(entry);
    if (entry && typeof entry === "object") {
      const item = entry as Record<string, unknown>;
      return normalizeExternalUrl(item.url ?? item.src ?? item.imageUrl ?? item.screenshotUrl);
    }
    return undefined;
  }).filter((url): url is string => Boolean(url));
  return urls.length ? Array.from(new Set(urls)) : undefined;
}

function normalizePluginApps(value: unknown): PluginAppEntry[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const apps = value.map((entry, index): PluginAppEntry | null => {
    if (typeof entry === "string") {
      const name = entry.trim();
      return name ? { id: makeSlug(name) || `app-${index + 1}`, name } : null;
    }
    if (!entry || typeof entry !== "object") return null;
    const item = entry as Record<string, unknown>;
    const name = typeof item.name === "string" ? item.name.trim() : typeof item.title === "string" ? item.title.trim() : "";
    if (!name) return null;
    const idValue = typeof item.id === "string" ? item.id : typeof item.slug === "string" ? item.slug : makeSlug(name);
    return {
      id: idValue || `app-${index + 1}`,
      name,
      description: typeof item.description === "string" && item.description.trim() ? item.description.trim() : undefined,
      logoUrl: normalizeExternalUrl(item.logoUrl ?? item.logo ?? item.iconUrl),
      websiteUrl: normalizeExternalUrl(item.websiteUrl ?? item.homepageUrl ?? item.website),
    };
  }).filter((entry): entry is PluginAppEntry => Boolean(entry));
  return apps.length ? apps : undefined;
}

function normalizePlugin(raw: unknown): PluginItem | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const id = typeof item.id === "string" ? item.id : typeof item.slug === "string" ? item.slug : "";
  const name = typeof item.name === "string" ? item.name : typeof item.title === "string" ? item.title : "";
  if (!id || !name) return null;
  const logoCandidate = item.logoUrl ?? item.logo ?? item.iconUrl ?? item.icon;
  const homepageCandidate = item.homepageUrl ?? item.homepage ?? item.website;
  const sourceCandidate = item.sourceUrl ?? item.listingUrl ?? item.url;
  const developerValue = item.developerName ?? item.developer;
  const developerName = typeof developerValue === "string"
    ? developerValue
    : developerValue && typeof developerValue === "object" && typeof (developerValue as Record<string, unknown>).name === "string"
      ? String((developerValue as Record<string, unknown>).name)
      : undefined;
  const permissions = normalizeStringList(item.permissions) ?? [];
  return {
    id, name,
    description: typeof item.description === "string" ? item.description : "Plugin integration",
    category: normalizeCategory(item.category),
    logoUrl: typeof logoCandidate === "string" && /^https?:\/\//.test(logoCandidate) ? logoCandidate : undefined,
    logoSource: typeof item.logoSource === "string" ? item.logoSource : undefined,
    logoSlug: typeof item.logoSlug === "string" ? item.logoSlug : undefined,
    domain: typeof item.domain === "string" ? item.domain : undefined,
    homepageUrl: typeof homepageCandidate === "string" && /^https?:\/\//.test(homepageCandidate) ? homepageCandidate : undefined,
    source: typeof item.source === "string" ? item.source : undefined,
    sourceUrl: typeof sourceCandidate === "string" && /^https?:\/\//.test(sourceCandidate) ? sourceCandidate : undefined,
    publisherName: typeof item.publisherName === "string" ? item.publisherName : developerName,
    about: typeof item.about === "string" ? item.about : typeof item.overview === "string" ? item.overview : undefined,
    uses: normalizeStringList(item.uses ?? item.useCases),
    howToUse: normalizeStringList(item.howToUse ?? item.usageInstructions),
    examplePrompts: normalizeStringList(item.examplePrompts ?? item.examples ?? item.prompts),
    capabilities: normalizeStringList(item.capabilities ?? item.features),
    apps: normalizePluginApps(item.apps ?? item.appEntries),
    screenshots: normalizeUrlList(item.screenshots ?? item.previewImages ?? item.gallery),
    version: typeof item.version === "string" && item.version.trim() ? item.version.trim() : undefined,
    categories: normalizeStringList(item.categories),
    privacyPolicyUrl: normalizeExternalUrl(item.privacyPolicyUrl ?? item.privacyUrl ?? item.privacyPolicy),
    termsOfServiceUrl: normalizeExternalUrl(item.termsOfServiceUrl ?? item.termsUrl ?? item.termsOfService ?? item.terms),
    documentationUrl: normalizeExternalUrl(item.documentationUrl ?? item.docsUrl ?? item.documentation),
    supportUrl: normalizeExternalUrl(item.supportUrl ?? item.helpUrl ?? item.support),
    integrationStatus: typeof item.integrationStatus === "string" ? item.integrationStatus : "directory-only",
    permissions,
    integrationType: item.integrationType === "mcp" || item.integrationType === "custom" ? item.integrationType : "app",
    endpointUrl: typeof item.endpointUrl === "string" && /^https?:\/\//.test(item.endpointUrl) ? item.endpointUrl : undefined,
    transport: item.transport === "sse" ? "sse" : item.transport === "streamable-http" ? "streamable-http" : undefined,
    globalInstallCount:
      typeof item.globalInstallCount === "number" && Number.isFinite(item.globalInstallCount) && item.globalInstallCount >= 0
        ? item.globalInstallCount
        : undefined,
  };
}

function SearchIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-[18px] w-[18px]" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.2 4.2"/></svg>;
}
function PlusIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-[18px] w-[18px]" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>;
}
function CloseIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-[17px] w-[17px]" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>;
}
function ChevronRight() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-[17px] w-[17px]" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>;
}
function ChevronLeft() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-[16px] w-[16px]" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>;
}
function ExternalLinkIcon() {
  return <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="h-3.5 w-3.5 shrink-0"><path d="M11 3h6v6"/><path d="m17 3-8 8"/><path d="M15 11v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4"/></svg>;
}

function PluginMark({ plugin }: { plugin: PluginItem }) {
  const candidates = useMemo(() => {
    const values = [plugin.logoUrl, plugin.logoSlug ? `https://cdn.simpleicons.org/${plugin.logoSlug}` : undefined,
      plugin.domain ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(plugin.domain)}&sz=128` : undefined,
      plugin.domain ? `https://${plugin.domain}/favicon.ico` : undefined];
    return Array.from(new Set(values.filter((value): value is string => Boolean(value))));
  }, [plugin.logoUrl, plugin.logoSlug, plugin.domain]);
  const candidateKey = candidates.join("|");
  const [failureState, setFailureState] = useState({ candidateKey, index: 0 });
  const index = failureState.candidateKey === candidateKey ? failureState.index : 0;
  const current = candidates[index];
  return <span className="plugin-mark flex h-[42px] w-[42px] shrink-0 items-center justify-center overflow-hidden rounded-[13px] border border-black/[0.055] bg-white p-[7px]">{current ? <img src={current} alt={`${plugin.name} logo`} width={28} height={28} loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-contain" onError={() => setFailureState((previous) => ({ candidateKey, index: Math.min((previous.candidateKey === candidateKey ? previous.index : 0) + 1, candidates.length) }))}/> : <span className="text-[10px] font-semibold text-neutral-500">{plugin.name.slice(0, 2).toUpperCase()}</span>}</span>;
}
function PluginRow({ plugin, added, pending = false, connected = false, showInstalledStatus = false, hideToggle = false, onOpen, onToggle }: { plugin: PluginItem; added: boolean; pending?: boolean; connected?: boolean; showInstalledStatus?: boolean; hideToggle?: boolean; onOpen: () => void; onToggle: () => void | Promise<void> }) {
  return <div className="plugin-row group flex min-h-[112px] min-w-0 items-center gap-4 rounded-[18px] border border-[#e5e5e5] bg-white px-4 py-3 transition-all duration-200 hover:border-[#d4d4d4] hover:bg-white hover:shadow-[0_5px_18px_rgba(0,0,0,0.065)] focus-within:border-[#cfcfcf] focus-within:bg-white"><button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3.5 text-left outline-none"><PluginMark plugin={plugin}/><span className="min-w-0 flex-1"><span className="plugin-row-name block text-[18px] font-semibold tracking-[-0.02em] text-[#202020]">{plugin.name}</span><span className="plugin-row-description mt-1 block text-[15px] leading-[1.5] text-neutral-500">{plugin.description}</span>{showInstalledStatus && <span className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px]"><span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-700"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500"/>Installed</span>{connected && <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/10 px-2 py-0.5 font-medium text-sky-700"><span className="h-1.5 w-1.5 rounded-full bg-sky-500"/>Connected</span>}</span>}</span></button>{plugin.sourceUrl && <a href={plugin.sourceUrl} target="_blank" rel="noreferrer" className="hidden shrink-0 text-[11px] text-neutral-400 underline underline-offset-2 md:inline md:opacity-0 md:transition-opacity md:group-hover:opacity-100 md:group-focus-within:opacity-100">Source</a>}{!hideToggle && <button type="button" onClick={() => void onToggle()} disabled={pending} aria-label={pending ? `Updating ${plugin.name}` : added ? `Remove ${plugin.name}` : `Add ${plugin.name}`} title={pending ? "Updating plugin" : added ? "Remove plugin" : "Add plugin"} className={`plugin-row-action flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-all active:scale-95 disabled:cursor-wait disabled:opacity-50 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 ${added ? "bg-black text-white hover:bg-neutral-800" : "text-neutral-500 hover:bg-black/[0.055] hover:text-black"}`}>{pending ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent"/> : added ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-[17px] w-[17px]"><path d="m5 12 4 4L19 6"/></svg> : <PlusIcon/>}</button>}</div>;
}
function PluginSkeletonRow() {
  return <div className="plugin-row flex min-h-[112px] min-w-0 items-center gap-4 rounded-[18px] border border-[#e5e5e5] bg-white px-4 py-3"><div className="h-[48px] w-[48px] shrink-0 animate-pulse rounded-[14px] bg-neutral-200"/><div className="min-w-0 flex-1 space-y-2"><div className="h-3 w-2/5 animate-pulse rounded-full bg-neutral-200"/><div className="h-2.5 w-4/5 animate-pulse rounded-full bg-neutral-100"/></div><div className="h-8 w-8 shrink-0 rounded-full"/></div>;
}
function PluginsSkeleton({ categoryView = false }: { categoryView?: boolean }) {
  return <div className="w-full pb-6 pt-5" aria-label="Loading plugins" role="status">{categoryView && <><div className="h-8 w-32 animate-pulse rounded-lg bg-neutral-200"/><div className="mt-3 h-3 w-64 animate-pulse rounded-full bg-neutral-100"/><div className="mt-5 h-[52px] w-full animate-pulse rounded-full border border-black/[0.04] bg-neutral-100"/></>}<div className="mt-9 space-y-7">{[0,1,2,3].map((section) => <section key={section}><div className="mb-2 flex items-center justify-between px-1"><div className="h-4 w-32 animate-pulse rounded-full bg-neutral-200"/><div className="h-7 w-7 animate-pulse rounded-full bg-neutral-100"/></div><div className="plugins-plugin-grid grid grid-cols-1 gap-3 lg:grid-cols-2">{[0,1,2,3].map((row) => <PluginSkeletonRow key={row}/>)}</div></section>)}</div></div>;
}

function ArcSpinner({ label = "Opening category" }: { label?: string }) {
  return (
    <div className="plugins-arc-loader" role="status" aria-label={label}>
      <span className="plugins-arc-spinner" aria-hidden="true" />
      <span className="text-[12px] font-medium text-neutral-500">{label}</span>
    </div>
  );
}

const PLUGINS_INTERFACE_THEME_CSS = String.raw`
/* Apostrophe Sans SemiBold — exact supplied TrueType font embedded in this component. */
@font-face {
  font-family: "Apostrophe Sans";
  src: url("data:font/ttf;base64,AAEAAAARAQAABAAQR0RFRnb5bBAAAPpUAAABaEdQT1OqCd/hAAD7vAAAU0pHU1VCiXyuhgABTwgAABSuT1MvMj1Ob/YAAAGYAAAAYFNUQVTlo8xEAAFjuAAAAERjbWFwljkCxgAAETAAAAiAZ2FzcAAAABAAAPpMAAAACGdseWbDqGXRAAAhWAAAq0poZWFkNFZBZwAAARwAAAA2aGhlYQxKDRsAAAFUAAAAJGhtdHidz6XrAAAB+AAADzhsb2NhZa057QAAGbgAAAeebWF4cAPoANgAAAF4AAAAIG1ldGFns8PCAAFj/AAAAC9uYW1lj9VwiwAAzKQAAAlKcG9zdIZfAhkAANXwAAAkXHByZXBoBoyFAAAZsAAAAAcAAQAAAAHMzYyBl0tfDzz1AAMD6AAAAADlqWZTAAAAAOc6yi//OP8HCSIELgAAAAYAAgAAAAAAAAABAAAD7f7ZAAAJYP84/SwJIgPoAAAAAAAAAAAAAAAAAAADzgABAAADzgB4ABAAXgAFAAEAAAAAAAAAAAAAAAAABAABAAQCXQJYAAUAAAKKAlgAAABLAooCWAAAAV4AMgFAAAAAAAAAAAAAAAAAoQAC/1AB5HsAAAAAAAAAAFZSQ0wAwAAg+wID7f7ZAAAEQAEGIAAAlwAAAAACFgLGAAAAIAAKAlgAKALFABMCxQATAsUAEwLFABMCxQATAsUAEwLFABMCxQATAsUAEwLFABMCxQATAsUAEwLFABMCxQATAsUAEwLFABMCxQATAsUAEwLFABMCxQATAsUAEwLJAA8CxQATA/sAEwK3AFAC1AArAtQAKwLUACsC1AArAtQAKwLUACsCxABQAsQAUALEAAwCxAAMAmcAUAJnAFACZwBQAmcAUAJnAFACZwBQAmcAUAJnAFACZwBQAmcAUAJnAFACZwBQAmcAUAJnAFACZwBQAmcAUAJnAFAC5wArAlgAUALWACsC1gArAtYAKwLWACsC1gArAtYAKwLWACsDAAArAs8AUALPAAcCzwBQASIAUAN7AFABIgBQASL/8wEi/+4BIgBPASIAUAEiAA0BIgA+ASIAAQEiACgBIv/qAmkANwJpADcCaQA3AqAAUAKgAFACoABQAkoAUAJKAFACSgBQAkoAUAJKAAoDhgBQAuwAUALsAFAC7ABQAuwAUALsAFAC7ABQAvsAKwL7ACsC+wArAvsAKwL7ACsC+wArAvsAKwL7ACsC+wArAvsAKwL7ACsC+wArAvsAKwL7ACsC+wArAvsAKwL7ACsC+wArAvsAKwL7ACsC+wArAvsAKwRVACsCmABQAnoAUAL1ACsCsQBQArEAUAKxAFACsQBQApwANQKcADUCnAA1ApwANQKcADUCnAA1AtUAUAJIAAsCSAALAkgACwJIAAsCSAALArsAQQK7AEECuwBBArsAQQK7AEECuwBBArsAQQK7AEECuwBBArsAQQK7AEECuwBBArsAQQK7AEECuwBBArsAQQK7AEECuwBBArsAQQLFABMD3wAlA98AJQPfACUD3wAlA98AJQKUAA0CZf/5AmX/+QJl//kCZf/5AmX/+QJl//kCZf/5AmX/+QJBABsCQQAbAkEAGwJBABsA0gArAkoAUALsAFACugBQAroAUAK6AFACugBQAckAKwHJACsByQArAckAKwHJACsByQArAckAKwHJACsByQArAckAKwLMACsCzAArAswAKwLMACsCzAArAswAKwLFABMCxQATAsUAEwLUACsCZwBQAmcAUAJnAFACZwBQAtYAKwEi/+wBIgBPASIAUAL7ACsC+wArAvsAKwK7AEECuwBBArsAQQPfACUCZf/5AmX/+QJBABsByQArAckAKwHJACsCzAArBI4AEwSDAEECRAAnAkQAJwJEACcCRAAnAkQAJwJEACcCRAAnAkQAJwJEACcCRAAnAkQAJwJEACcCRAAnAkQAJwJEACcCRAAnAkQAJwJEACcCRAAnAkQAJwJEACcCRAAnAkQAJwOxACcCbQBGAkQAJwJEACcCRAAnAkQAJwJEACcCRAAnAm0AJwLKACcCbQAnAlsAJwJPACcCTwAnAk8AJwJPACcCTwAnAk8AJwJPACcCTwAnAk8AJwJPACcCTwAnAk8AJwJPACcCTwAnAk8AJwJPACcCTwAnAk8AJwGtADMCbAAnAmwAJwJsACcCbAAnAmwAJwJsACcCbAAnAocAJwJZAEYCWQACAln/6gENAEQBDQBGAQ0ARgEN/+kBDQAOAQ0ARAENAEQBDQACAQ0AMwEN//YBDQAcAQ3/3wIqAEQBNP/9ATT//QE0//0BNP/9AnQARgJ0/+kCdABGASkARgEpAEYBbgBGASkARgEpAAQDfABGAlkARgJZAEYCWQBGAlkARgJZAEYCWQBGAlsAJwJbACcCWwAnAlsAJwJbACcCWwAnAlsAJwJbACcCWwAnAlsAJwJbACcCWwAnAlsAJwJbACcCWwAnAlsAJwJbACcCWwAnAlsAJwJbACcCWwAnAlsAJwPYACcCbQBGAmYARgJtACcBmQBGAZkARgGZAD4BmQA5AikAJwIpACcCKQAnAikAJwIpACcCKQAnAnkARgGrAC0BqwAtAbEALQGrAC0BqwAtAlUARgJVAEYCVQBGAlUARgJVAEYCVQBGAlUARgJVAEYCXQBGAl0ARgJdAEYCXQBGAl0ARgJdAEYCVQBGAlUARgJVAEYCVQBGAlUARgJIABUDRwAVA0cAFQNHABUDRwAVA0cAFQJ0AC4COgAVAjoAFQI6ABUCOgAVAjoAFQI6ABUCOgAVAjoAFQI3ADICNwAyAjcAMgI3ADIBAgBGASkARgJZAEYCSAAiAkgAIgJIACICSAAiAkgAIgJIACICSAAiAkgAIgJIACICSAAiAkgAIgJIACICSAAiAkgAIgJIACICSAAiAkgAIgJIACICSAAiAkgAIgJtACcCbQAnAm0AJwJtACcCbQAnAm0AJwJtACcCbQAnAm0AJwJtACcCbQAnAm0AJwJtACcCbQAnAm0AJwJtACcCbQAnAm0AJwJtACcCbQAnASAAUAEgAFABbgBQASAAQgEgAAQCRAAnAkQAJwJEACcCRAAnAkQAJwJPACcCTwAnAk8AJwJPACcCbAAnAQ0ARQEN/+IBDQBFAQ0ARQENABwCKgBFATT//QJbACcCWwAnAlsAJwJVAEYCVQBGAl0ARgNHABUCOgAVAjoAFQI3ADICSAAiAkgAIgJIACICSAAiAm0AJwJtACcCbQAnAm0AJwL1ADMCnAAzAsYAMwMDAC0BpgAoAbUAKALFABMCoABQArcAUAInAFACJwBQAicAUAJjACgDKAAkAmcAUAJnAFACZwBQA84ADQKDACQC7ABQAuwAUALpAE0CnQBQAp0AUALhADcDhgBQAs8AUAL7ACsCzwBQApgAUALUACsCWwAAApkAEwKZABMDdAArApQADQMFAFACwgA2A9QAUAQJAFACzwBQAqIAUAOEAFADIAAoBGgANwRPAFACnAA1AuAAKwLgACUBIgBQASIAGAJpADcDQQALA9wAUAKpADYDPgALAxIAKAL+AA0C+wArAuYAEwPpAA0CugBQAxQAUAJl//kCZf/5ArcADQL9ADYCwgBQASIAUALnACsC7ABQAvsAKwKZABMByQArAckAKwHJACsCZwBQASIAHQHJACsCRAAnAlUAKwJhAEYB1ABGAdQARgHUAEYCJgAeAogAGgJPACcCTwAnAk8AJwOzAC4CIQAkAlQARgJUAEYCVABGAnAARgJwAEYCegAyAtQARgJaAEYCWwAnAloARgJtAEYCRAAnAjoAJwI6ABUCOgAVAyAAJwJ0AC4CegBGAmwARgNWAEYDdgBGAloARgIyAEYDBABGAnYAMgOgADIDgABGAikAJwJOACcCTgAnAQ0ARAENAA4BNP/9AlkABgNDAEYCXwBGAlkABgJQABQC6wAuAlsAJwJJABUDrQAuAmcARgJ+AEYCTgAVAk4AFQJ7AC4CkABGAlkARgEgAFACTwAnAlQARgJbACcCOgAVAkgAIgJtACcCTwAnAQ0ARQENABMBNP/9Ar8AEwLzACsCaAATAlUARgKZAC0CqwAuAasAJgKCADsCfQAuAoMAGgKQADkCZwAuAhoAFAKEACQCagAkAzAAJwMwACcDMAAnAzAAJwMwACcDMAAnAzAAJwMwACcDMAAnAzAAJwNFACcDRQAnA0UAJwNFACcDRQAnA0UAJwNFACcDRQAnA0UAJwNFACcCqwAuAcAACwJwACQCcABbAnAAMgJwACgCcAAbAnAAKgJwAC4CcAA1AnAAGgJwACwBnwAoAQwAFAFsACkBZQAUAV4ACgFxACgBiAAoATYAFAF2AB4BiAApAZ8AKAEMABQBbAApAWUAFAFeAAoBcQAoAYgAKAE2ABQBdgAeAYgAKQCm/zgDPgAUAzcAFAN3ACkDAgAUAzsAFANDABQDSAAUA4EAFAONACgDNAAUAZ8AKAEMABQBbAApAWUAFAFeAAoBcQAoAYgAKAE2ABQBdgAeAYgAKQGfACgBDAAUAWwAKQFlABQBXgAKAXEAKAGIACgBNgAUAXYAHgGIACkA7AAAAOwAAAJYAAACWAAACWAAPgcIAD4EsAA+AOEAJwDhACcBMgBQATIAUAKOACcA8wAwAPMAMAJFACcCRQAnAOEAJwFZACcBqAAnAY4AJwIo//8B/AAiAeUAIAC2ABIA7gAnAUAAUAFAAFAClgAnAO4AJwDuACcCRQAnAkUAJwDuACcA4QAnAJ3//gDiACEBogAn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AyQC9QNDA2IDMgMlAwoDCwLzA0wC6QMFAugC9gLqAusDUwNQA1IC7wMxAAEAGQAaACAAJAA2ADcAPwBCAE4AUQBUAFkAWgBgAHcAeQB6AH4AhQCKAJ0AngCjAKQArAMOAvcDDwNaAwgDvQDjAPsA/AECAQYBGAEZASEBJAExATUBOAE9AT4BRAFbAV0BXgFiAWkBbgGBAYIBhwGIAZADDAM8Aw0DWALiAu4DQQNKA0IDSwM9AzQDuwM1AesDIANZAzYDxQM5A1YC2QLaA74CggMzAvEDxgLYAewDIQLGAsMCxwLwABIAAgAKABcAEAAWABgAHQAwACUAJwAtAEkARABFAEYAIwBeAGoAYQBiAHUAaANOAHQAkACLAI0AjgClAHgBaAD0AOQA7AD5APIA+AD6AP8BEgEHAQkBDwErASYBJwEoAQUBQgFOAUUBRgFZAUwDTwFYAXQBbwFxAXIBiQFcAYsAFAD2AAMA5QAVAPcAGwD9AB4BAAAfAQEAHAD+ACEBAwAiAQQAMgEUAC4BEAAzARUAJgEIADoBHAA4ARoAPAEeADsBHQBBASMAQAEiAE0BLwBLAS0ATAEuAEcBJQBDATAAUAE0AFMBNwBVATkAVwE7AFYBOgBYATwAWwE/AF0BQQBcAUAAXwFDAHMBVwByAVYAdgFaAHsBXwB9AWEAfAFgAH8BYwCCAWYAgQFlAIABZACIAWwAhwFrAIYBagCcAYAAmQF9AIwBcACbAX8AmAF8AJoBfgCgAYQApgGKAKcArQGRAK8BkwCuAZIAbAFQAJIBdgAJAOsAPgEgADkBGwBSATYAgwFnAIkBbQPAA8EDzAPCA7wDwwPHA8QDvwOVA5YDmQOdA54DmwOUA5MDnwOcA5cDmgOjA6UDpgH2AfcCHgHxAhYCFQIYAhkCGgITAhQCGwH+AfwCCAIPAe0B7gHvAfAB9AH1AfgB+QH6AfsB/QIJAgoCCwIMAg0CDgISAhECEAIXAhwCHQI2AjcCOAI5Aj0CPgJBAkICQwJEAkYCUgJTAlQCVQJWAlcCWwJaAlkCYAJlAmYCPwJAAmcCOgJfAl4CYQJiAmMCXAJdAmQCRwJFAlECWAIfAmgCIAJpAiECagIiAmsB8gI7AfMCPAIjAmwCJAJtAiUCbgImAm8CJwJwAigCcQIpAnICKgJzAiwCdQItAnYCLgJ3Ai8CeAA9AR8AogGGAJ8BgwChAYUAEQDzABMA9QALAO0ADQDvAA4A8AAPAPEADADuAAQA5gAGAOgABwDpAAgA6gAFAOcALwERADEBEwA0ARYAKAEKACoBDAArAQ0ALAEOACkBCwBKASwASAEqAGkBTQBrAU8AYwFHAGUBSQBmAUoAZwFLAGQBSABtAVEAbwFTAHABVABxAVUAbgFSAI8BcwCRAXUAkwF3AJUBeQCWAXoAlwF7AJQBeACpAY0AqAGMAKoBjgCrAY8DHgMfAxoDHAMdAxsDPgM/AvIDQAM3AsQCxQLIA20DZwNpA2sDbwNwA24DaANqA2wDXwNNA1UDVAOKA44DiwOPA4wDkAONA5EDiQOHA4gAsAGUuAH/hbAEjQAAAAAmAEAATABYAGQAdACAAIwAmACkALAAvADMANgA5ADwAPwBCAEUASABLAE4AUQBUAFzAacB1wHjAe8B+wIHAhMCMAI8AkcCUgJoAnQCgAKMApgCqAK0AsACzALYAuQC8AL8AwgDFAMgAywDZwOAA7sDxwPTA98D6wP3BAMEPwRcBGcEcwR/BIsElwSjBK8EuwTGBNIE3gTqBPUFAQUhBS0FOQVTBV8FawV7BYcFkwWfBaoFxAXaBeYF8gX+BgoGLwZhBm0GeQaFBpUGoQatBrkGxQbRBt0G6Qb1BwUHFQclBzUHRQdVB2EHbAd4B7gH2gf8CDwIbQh5CIUIkQjZCOUI8Qj9CQkJFQlGCVcJYgluCXkJhQmmCbIJvgnKCdYJ4gnuCfoKBgoWCiYKNgpGClYKZgpyCn4KigqWCqoKxgrSCt4K6gr2CxALJQsxCz0LSQtVC2ELbQt5C48LmwunC7MLwgvOC9oMAwwPDBsMJww8DEgMVAxgDGwMeAyEDJAMnAyoDN4M6gz2DQINDg0aDSoNNg1CDU4NXg1qDXYNgg2ODZoNpg2xDcENzQ3dDekN9Q4FDhEOHQ4pDjUOQQ5NDlgOZA5wDnwOxA7QDtsO5g71DwAPCw8WDyEPLA83D0YPUQ9cD2cPcg9+D4kPlQ+gD6wPuA/DECkQXBCLEJcQohCuELkQxRD4EQQREBFUEYYRkhGdEagRsxHCEc0R2BHjEe4R+hIGEhISHhIpEnkShBK2EtITFxMiEy0TOBNEE1ATWxOnE8sT1xPjE+4T+hQFFBAUGxQmFDQUPxRKFFUUYxRuFIEUjBSiFK0UuBTPFNsU5xT8FQgVFBUfFSoVZhWMFZgVoxWvFboV8RYdFikWNBY/Fk4WWRZkFm8WehaGFpIWnhaqFroWyhbZFukW+BcIFxMXHhcpFzUXbBehF9gX8xf+GAkYFBhWGGIYbRh4GIMYjxjKGOcZChkvGToZRhloGXQZfxmKGZUZoRmsGbgZxBnUGeQZ8xoDGhIaIhotGjkaRRpQGmIafhqKGpYaohquGsca5hryGv0bCBsUGx8bKxs2G0wbWBtjG28bfxuKG5Yb0hveG+kb9BwDHA4cGRwkHC8cOhxJHFQcXxxqHHYcgRyMHJgcpByvHOcc8xz+HQkdGB0jHS4dOR1EHU8dXh1pHXQdfx2LHZcdoh2uHbodxR3RHd0d6R30Hf8eDh4dHigeNB5AHk8eWh5mHnIefh6JHpQenx6tHrsezh7ZHuge8x8DHw4fGh8qHzYfQR9NH1kfaB93H4Ifjh+dH6wftx/DH88f3x/rH/cgPSBjIGsgjyCXIKggtCDHIOAhCCEQIRwhKCFQIZQhqiG2IdMh7SH5IhgiICIoIjAiQiJKIlIiWiJ7IociwiLKIuYjDCMmI0ojYiODI48jsiPoJBwkJCRbJJIkmiSmJK4k2iUSJT4leiWgJdkmLCZKJnomnSbEJswm6CcMJzsnYidqJ3Infie3J8MnyyfXJ98n6yf3KAMoCyhSKIUoliiiKLUozSj2KP4pCikVKTcpdSmKKZUpoCm4KcQp4Sn+KhcqHyoxKjkqQSpSKloqZSqbKqMqvirjKvwrHis1K1crYyuJK7wr6yvzLCksXSxoLHMsfiyKLMEs6C0ZLT8tei3FLeIuDS4tLk8uZy6FLqcu1C7cLuQvFi8hL1IvXS9lL20veC+DL44vmS+sL+cwFjA/MGIwkTClMNgxGTE0MW0xsjHKMhkyXzKnMtQzHzN1M6gz8DRENHY01TUqNTY1QjVONVo1ZjVyNX41ijWWNgQ2OzZVNoE2mzajNqs2sza7NsM2yzbTNts25DbtNvY2/zcINxE3GjcjNyw3ZzdvN3c3fzeHN483lzefN6c3rzfqN/g4CDgYOCg4ODhIOFg4aDh4OIg4mDihOKo4szi8OMU4zjjXOOA46TkkOVE5ZDmVOdI56joZOlQ6bDqxOuw67DrsOuw67DsHOyI7PTtIO1g7ZDtwO4A7nDu4O+w8ITwqPEY8Zzx6PJ88rjy8PMU82zznPPM9Az0pPU89jT3MPdU93j3nPfA9/D4IPhQ+ID5QPmU+ej6tPuA+8j8DPxc/Kj85P0k/Wj9rP4I/mj+4P9U/3T/pQANAEEAgQClAREBQQGFAckCIQJdAo0DAQOlBJEE+QVhBc0GbQglCeEKZQwxDY0N/Q+lET0SjRPJFIUVNRVpFZkVzRYdFmkW0RfBGJkZ1RsNHBUdPR3tHpEfZSAVIQEhjSHZIgkiaSMdI2kj1SQhJHEk1SU9JaElzSZxJrEm/Sg9KMkpISl5KdUqQStJLIUuPS5tLrEu+S9lL9EwPTClMQ0xdTHZMkEy+TOxNH005TVJNf02sTcJN103uTgROG044TkxOZE54TpBOo065TsxO4k73TwxPLE9mUDVQUVBeUGtQeFCGUJpQrlDCUNdQ8VECUQ5RG1EoUTRRQlFUUWZRgFGmUdFR3lH/Ug9SK1I3UkdST1J2UptSqFK1UsJS0VLyUxNTR1OFU55Tt1PkVBpUJ1Q0VENUVFR5VI9UpVTKVNJU2lTiVOpU9lT+VQZVDlUWVR5VJlUuVTZVPlVGVVRVXFVrVaUAAAAEACgAAAI1AsYAAwAHAAsADwAAcxEhESUhESETJwEXAwE3ASgCDf4UAcv+NQgVAdAVFf4wFQHQAsb9OiQCfv1vHQKHHf15Aocd/XkAAgATAAACsgLGAAcACgAAcwEzASMnIQcTMwMTAQCfAQCIO/7nO2HNZgLG/TqoqAEXASwA//8AEwAAArIDjgQmAAEAAAAHA5YBAgCw//8AEwAAArIDkAQmAAEAAAAHA5sApACw//8AEwAAArIEDwQmAAEAAAAHA6sApACw//8AE/9mArIDkAQmAAEAAAAnA6IBAgAAAAcDmwCkALD//wATAAACsgQPBCYAAQAAAAcDrACkALD//wATAAACsgQmBCYAAQAAAAcDrQCkALj//wATAAACsgQuBCYAAQAAAAcDrgCkALD//wATAAACsgOUBCYAAQAAAAcDmgCeALD//wATAAACsgOUBCYAAQAAAAcDmQCeALD//wATAAACsgPtBCYAAQAAAAcDrwCfALD//wAT/2YCsgOUBCYAAQAAACcDogECAAAABwOZAJ4AsP//ABMAAAKyA+0EJgABAAAABwOwAJ8AsP//ABMAAAKyA/wEJgABAAAABwOxAJ8AsP//ABMAAAKyBB4EJgABAAAABwOyAJ4AsP//ABMAAAKyA38EJgABAAAABwOTAJkAsP//ABP/ZgKyAsYEJgABAAAABwOiAQIAAP//ABMAAAKyA44EJgABAAAABwOVALcAsP//ABMAAAKyA6kEJgABAAAABwOfAOgAsP//ABMAAAKyA3YEJgABAAAABwOeAKsAsP//ABP/KQLWAsYEJgABAAAABwOmAeEAAP//AA8AAAKuA7gEJgAB/AAABwOcANYAtP//ABMAAAKyA5QEJgABAAAABwOdAJQAsAABABMAAAPJAsYAEwAAcwEhFSEVIRUhFSEVITUhNzMRIwETAXwCMv7DATH+zwFF/jn+4zXoLv7KAsZxuXC7cahvAUD9qQAAAwBQAAACgQLGABAAGQAiAABzESEyFhUUBgYHJxYWFRQGIyczMjY1NCYjIzUzMjY1NCYjI1ABCoKHJUcyAVtih3yspj1HRj6mhEBIRkKEAsZcZC1DJgICA11NYmFuMjExNGYwLjAuAAABACv/8AKuAtYAHgAARSImJjU0NjYzMhYXByYmIyIGBhUUFhYzMjY3Fw4CAXRhlFRSlGSIlheIDVZKPFgwMVg6T1cMiA5QgxBZpXRyp1uHeQdGUEB0T1BzPldMB1N5Qf//ACv/8AKuA44EJgAaAAAABwOWARMAsP//ACv/8AKuA5QEJgAaAAAABwOaAK8AsP//ACv/HAKuAtYEJgAaAAAABwOlAMsAAP//ACv/8AKuA5QEJgAaAAAABwOZAK8AsP//ACv/8AKuA38EJgAaAAAABwOUAQoAsAACAFAAAAKdAsYACAARAABzETMyFhUUBiMnMzI2NTQmIyNQ7Kq3tKdwam9sbG9qAsa5q6q4cXh5e3j//wBQAAACnQOUBCYAIAAAAAcDmgCAALD//wAMAAACnQLGBCYAIAAAAAYDs6AV//8ADAAAAp0CxgQmACAAAAAGA7OgFQABAFAAAAI2AsYACwAAcxEhFSEVIRUhFSEVUAHe/qQBUP6wAWQCxnG5cLtx//8AUAAAAjYDjgQmACQAAAAHA5YA3wCw//8AUAAAAjYDlAQmACQAAAAHA5oAewCw//8AUAAAAjYDlAQmACQAAAAHA5kAewCw//8AUAAAAlID7QQmACQAAAAHA68AfQCw//8AUP9mAjYDlAQmACQAAAAnA6IA4QAAAAcDmQB7ALD//wBQAAACNgPtBCYAJAAAAAcDsAB9ALD//wBQAAACNgP8BCYAJAAAAAcDsQB9ALD//wBQAAACNgQeBCYAJAAAAAcDsgB8ALD//wBQAAACNgN/BCYAJAAAAAcDkwB2ALD//wBQAAACNgN/BCYAJAAAAAcDlADXALD//wBQ/2YCNgLGBCYAJAAAAAcDogDhAAD//wBQAAACNgOOBCYAJAAAAAcDlQCVALD//wBQAAACNgOpBCYAJAAAAAcDnwDGALD//wBQAAACNgN2BCYAJAAAAAcDngCJALD//wBQ/ykCWgLGBCYAJAAAAAcDpgFlAAD//wBQAAACNgOUBCYAJAAAAAcDnQByALAAAQAr//ACvALWACcAAEEhHgIzMjY2NTU0JiYjIgYGByc+AjMyFhYVFA4CIyIuAjU1IQJA/nYKMEwxO1ozNFs6JD4xEIkWVXhJZJdVNFt6Rz90WjQCGQEkQVcrNmtOG1BvOxo1JwlFYzZYpnVail8wLlqIWjUAAAEAUAAAAisCxgAMAABzESEVITcRJyEVITcRUAHb/mBHRwGO/nJHAsZxSf66O3A7/qIAAQAr//ACpgLWACYAAEUiJiY1NDY2MzIWFhcHJiYjIgYGFRQWFjMyNjY3IzUhESMnFw4CAW9lkk1PlGhae0oPiAtNTURXKypZRDVMLAKvAS5UCBALQ2MQX6Zta6hhPm5IBz9LRnVISnRDLE0vZf6SnAowSSkA//8AK//wAqYDkAQmADcAAAAHA5sAuACw//8AK//wAqYDlAQmADcAAAAHA5oAsgCw//8AK//wAqYDlAQmADcAAAAHA5kAsgCw//8AK/8HAqYC1gQmADcAAAAHA6MBBQAA//8AK//wAqYDfwQmADcAAAAHA5QBDQCw//8AK//wAqYDdgQmADcAAAAHA54AvwCwAAIAK//wAtoC1gADACcAAGU1IRUFIiYmNTQ2NjMyFhcHLgIjIgYGFRQWFjMyNjY3IzUhFRQGBgF4AWL+nG2TS06Wa3+VFogHJkM0RVgqK1ZCO04pAa8BLkmIokhIsmKnaWmoY4RwByk+I0Z1SEp1Qi1TOVQrbphNAAEAUAAAAn8CxgAPAABzETMRJyEHETMRIxEXITcRUII8AaI7goI7/l48Asb+rSsrAVP9OgFXKir+qf//AAcAAALHAsYEJgA/AAAABgOo8xD//wBQAAACfwOUBCYAPwAAAAcDmQCiALAAAQBQAAAA0gLGAAMAAHMRMxFQggLG/Tr//wBQ//ADOgLGBCYAQgAAAAcATgESAAD//wBQAAABFQOOBCYAQgAAAAcDlgAwALD////zAAABLwOUBCYAQgAAAAcDmf/MALD////uAAABNAN/BCYAQgAAAAcDk//HALD//wBPAAAA0wN/BCYAQgAAAAcDlAAnALD//wBQ/2YA0gLGBCYAQgAAAAYDojAA//8ADQAAANIDjgQmAEIAAAAHA5X/5gCw//8APgAAAOYDqQQmAEIAAAAHA58AFwCw//8AAQAAASEDdgQmAEIAAAAHA57/2QCw//8AKP8pAPYCxgQmAEIAAAAGA6YBAP///+oAAAE3A5QEJgBCAAAABwOd/8MAsAABADf/8AIoAsYAEQAARSImJic3FhYzMjY1ETMRFAYGATBNcDsBgwI9Nzg+gj5vEEN3TAdOTk9NAcn+N1J5QgD//wA3//ACawOOBCYATgAAAAcDlgGHALD//wA3//AChQOUBCYATgAAAAcDmQEjALAAAQBQAAACkwLGAAsAAHMRMxEBMwEBIwMHFVCCARaa/vYBG5XcUALG/rwBRP7I/nIBNVva//8AUAAAApMDlAQmAFEAAAAHA5oAjwCw//8AUP8HApMCxgQmAFEAAAAHA6MA7QAAAAEAUAAAAiMCxgAGAABzETMRJyEVUIJHAZgCxv1iSXH//wBQAAACIwOOBCYAVAAAAAcDlgAwALD//wBQAAACIwLGBCYAVAAAAAcDmAFSAAD//wBQ/wcCIwLGBCYAVAAAAAcDowDEAAD//wAKAAACIwLGBCYAVAAAAAYDtOLzAAEAUAAAAzYCxgAMAABzETMTEzMRIxEDIwMRUK/ExK+Cs3yzAsb92gIm/ToB6v4XAen+FgABAFAAAAKcAsYACQAAcxEzAREzESMBEVCYATKCnP7SAsb96gIW/ToCB/35//8AUAAAApwDjgQmAFoAAAAHA5YBHgCw//8AUAAAApwDlAQmAFoAAAAHA5oAugCw//8AUP8HApwCxgQmAFoAAAAHA6MBAAAA//8AUAAAApwDlAQmAFoAAAAHA50AsACwAAIAUP9iApwCxgAJABUAAHMRMwERMxEjAREXNTMyNjU1MxUUBiNQmAEygpz+0rNiHBx9UkwCxv3qAhb9OgIH/fmeYBsbb21GUgAAAgAr//AC0ALWAA8AHwAARSImJjU0NjYzMhYWFRQGBicyNjY1NCYmIyIGBhUUFhYBfWmYUVGYaWuXUVGXa0FbMTFbQT9cMTFcEFmmc3OnWlqnc3OmWXE9c1FRdD4+dFFRcz0A//8AK//wAtADjgQmAGAAAAAHA5YBHACw//8AK//wAtADlAQmAGAAAAAHA5kAuACw//8AK//wAtAD7QQmAGAAAAAHA68AugCw//8AK/9mAtADlAQmAGAAAAAnA6IBHQAAAAcDmQC4ALD//wAr//AC0APtBCYAYAAAAAcDsAC6ALD//wAr//AC0AP8BCYAYAAAAAcDsQC6ALD//wAr//AC0AQeBCYAYAAAAAcDsgC5ALD//wAr//AC0AN/BCYAYAAAAAcDkwCzALD//wAr/2YC0ALWBCYAYAAAAAcDogEdAAD//wAr//AC0AOOBCYAYAAAAAcDlQDSALD//wAr//AC0AOpBCYAYAAAAAcDnwEDALD//wAr//AC0ANZBCYAYAAAAAcDoQG2ALD//wAr//AC0AOOBCYAYAAAACcDoQG2ALAABwOWARwAsP//ACv/ZgLQA1kEJgBgAAAAJwOhAbYAsAAHA6IBHQAA//8AK//wAtADjgQmAGAAAAAnA6EBtgCwAAcDlQDSALD//wAr//AC0AOpBCYAYAAAACcDoQG2ALAABwOfAQMAsP//ACv/8ALQA5QEJgBgAAAAJwOhAbYAsAAHA50ArwCw//8AK//wAtADjgQmAGAAAAAnA5YA0gCwAAcDlgF0ALD//wAr//AC0AN2BCYAYAAAAAcDngDGALD//wAr//AC0ALWBCYAYAAAAAYDtSEA//8AK//wAtADlAQmAGAAAAAHA50ArwCwAAIAK//wBCQC1gAaACoAAEUiJiY1NDY2MzIWFzUhFSEVIRUhFSEVITUGBicyNjY1NCYmIyIGBhUUFhYBfGiXUlKXaEhwJgHC/sABNP7MAUj+NiZwSEdaLCxaR0RaLS1aEFumcXKnWzEvUHG5cLtxTy0ycUN0Skp1RER1Skp0QwAAAgBQAAACbALGAAsAFAAAcxEhMhYVFAYGIyMRETMyNjU0JiMjUAETfYxAdlORi0JHR0KLAsZ4akdnNv8AAXE6OTg5AAACAFAAAAJOAsYAEQAVAAB3NTMyNjU0JiMjNTMyFhUUBiMHETMRec9AQEBAz9F7iYl7+oKVcjM0MzRxcWdncpUCxv06AAIAK//AAsoC1gAUACkAAEUnBgYjIiYmNTQ2NjMyFhYVFAYHFyUyNjcnMxc2NjU0JiYjIgYGFRQWFgIwOBdBJmiWUU2Xa22WTUQ/XP7XERoKY3I8JCYrWUZFWSssWUBHCg1gqGppqGNjqGlimzJzoQQEfE8gZUdGdUhIdUZFdUcAAgBQAAACegLGABYAHwAAcxEhMhYWFRQGBgcnMhYXFyMnJiYjIxERMzI2NTQmIyNQASlNcD4qRysFRUsFEoQPAzA4qp87QkNAmQLGNGBBMUwuBQo+QM26Kij+9AF+ODM0OP//AFAAAAJ6A44EJgB6AAAABwOWAPUAsP//AFAAAAJ6A5QEJgB6AAAABwOaAJEAsP//AFD/BwJ6AsYEJgB6AAAABwOjAPAAAAABADX/8AJnAtYAMAAARSImJic3HgIzMjY2NTQmJicuAjU0NjYzMhYWFwcuAiMiBhUUFhYXHgIVFAYGAVxYgEkGhAYpRTEqOx8aSklYajA+clBVdkQIgwUlPy04QRtGP19wMEJ4ED5vSgguQCEVKR4bKyMRFDNNOj5fNT1qRQYnOiEzKh0mGw8UPlI1QV8zAP//ADX/8AJnA44EJgB+AAAABwOWAOMAsP//ADX/8AJnA5QEJgB+AAAABwOaAH8AsP//ADX/HAJnAtYEJgB+AAAABwOlAKsAAP//ADX/8AJnA5QEJgB+AAAABwOZAH8AsP//ADX/BwJnAtYEJgB+AAAABwOjAOEAAAABAFAAAAKeAsYAIQAAcxE0NjMhFQU3MhYVFAYGIyM1MzI2NTQmIyM1NxcjIgYVEVB8cwE5/vgKkZNAeFR9fT9ITUNk+wnqNjcB3294du5JamRFYzVxOjI1OF/qPjs7/iEAAAEACwAAAjwCxgAHAABzESM1IRUjEePYAjHXAlVxcf2rAP//AAsAAAI8AsYEJgCFAAAABgOz9gD//wALAAACPAOUBCYAhQAAAAcDmgBfALD//wAL/xwCPALGBCYAhQAAAAYDpXkA//8AC/8HAjwCxgQmAIUAAAAHA6MArwAAAAEAQf/wAnoCxgATAABFIiYmNREzERQWMzI2NREzERQGBgFdVoFFglBKSlGCRn8QQnlTAcj+OEtSUksByP44U3lC//8AQf/wAnoDjgQmAIoAAAAHA5YA/ACw//8AQf/wAnoDkAQmAIoAAAAHA5sAnwCw//8AQf/wAnoDlAQmAIoAAAAHA5kAmACw//8AQf/wAnoDfwQmAIoAAAAHA5MAkwCw//8AQf9mAnoCxgQmAIoAAAAHA6IA/QAA//8AQf/wAnoDjgQmAIoAAAAHA5UAsgCw//8AQf/wAnoDqQQmAIoAAAAHA58A4wCw//8AQf/wAtADWQQmAIoAAAAHA6EB2ACw//8AQf/wAtADjgQmAIoAAAAnA6EB2ACwAAcDlgD8ALD//wBB/2YC0ANZBCYAigAAACcDoQHYALAABwOiAP0AAP//AEH/8ALQA44EJgCKAAAAJwOhAdgAsAAHA5UAsgCw//8AQf/wAtADqQQmAIoAAAAnA6EB2ACwAAcDnwDjALD//wBB//AC0AOUBCYAigAAACcDoQHYALAABwOdAI8AsP//AEH/8AJ6A44EJgCKAAAAJwOWALIAsAAHA5YBVACw//8AQf/wAnoDdgQmAIoAAAAHA54ApgCw//8AQf8rAnoCxgQmAIoAAAAHA6YA/gAC//8AQf/wAnoDtAQmAIoAAAAHA5wA0wCw//8AQf/wAnoDlAQmAIoAAAAHA50AjwCwAAEAEwAAArICxgAGAABhATMTEzMBART+/4nHxon+/gLG/csCNf06AAABACUAAAO6AsYADAAAcwMzExMzExMzAyMDA+O+iYKDeYOBir6QfHwCxv3uAhL97gIS/ToB5v4a//8AJQAAA7oDjgQmAJ4AAAAHA5YBjwCw//8AJQAAA7oDlAQmAJ4AAAAHA5kBKwCw//8AJQAAA7oDfwQmAJ4AAAAHA5MBJQCw//8AJQAAA7oDjgQmAJ4AAAAHA5UBRACwAAEADQAAAocCxgALAABzEwMzFzczAxMjAwMN7+2YpaGX7O+XpqYBZAFi///+oP6aAQP+/QAB//kAAAJsAsYACAAAcxEDMxMTMwMR8fiSqKeS+AEYAa7+0gEu/lL+6P////kAAAJsA44EJgCkAAAABwOWANIAsP////kAAAJsA5QEJgCkAAAABwOZAG4AsP////kAAAJsA38EJgCkAAAABwOTAGkAsP////n/ZgJsAsYEJgCkAAAABwOiANIAAP////kAAAJsA44EJgCkAAAABwOVAIcAsP////kAAAJsA6kEJgCkAAAABwOfALgAsP////kAAAJsA5QEJgCkAAAABwOdAGQAsAABABsAAAImAsYACQAAczUBITUhFQEhFRsBYf6uAfD+nAFwcAHlcXD+G3EA//8AGwAAAiYDjgQmAKwAAAAHA5YAyACw//8AGwAAAiYDlAQmAKwAAAAHA5oAZACw//8AGwAAAiYDfwQmAKwAAAAHA5QAwACwAAEAKwFQAKcCxgAFAABTJzUzFQc4DXwNAVDwhobw//8AUP8HAiMCxgQmAFQAAAAHA6MAxAAA//8AUP8HApwCxgQmAFoAAAAHA6MA/gAAAAIAUAAAAoQCxgAQABkAAHMRITIWFRQGBxMjAyIiIyMRETMyNjU0JiMjUAETfotGRKKNkwIEA4mLQElJQIsCxnVpRmgX/t0BDf7zAX42NDU4AP//AFAAAAKEA44EJgCzAAAABwOWAPIAsP//AFAAAAKEA5QEJgCzAAAABwOaAI4AsP//AFD/BwKEAsYEJgCzAAAABwOjAN4AAAABACsAAAGeAsYACwAAczUzESM1IRUjETMVK3hyAWdyeHEB5HFx/hxxAP//ACsAAAGeA44EJgC3AAAABwOWAIMAsP//ACsAAAGeA5QEJgC3AAAABwOZAB8AsP//ACsAAAGeA38EJgC3AAAABwOTABoAsP//ACsAAAGeA38EJgC3AAAABwOUAHsAsP//ACv/ZgGeAsYEJgC3AAAABwOiAIMAAP//ACsAAAGeA44EJgC3AAAABwOVADkAsP//ACsAAAGeA3YEJgC3AAAABwOeAC0AsP//ACv/KQHCAsYEJgC3AAAABwOmAM0AAP//ACsAAAGeA5QEJgC3AAAABwOdABYAsAABACv/8AKmAtYAIwAARSImJjU0NjYzMhYXBy4CIyIGBhUUFhYzMjY2NyM1IRUUBgYBdm2TS06Wa3+VFogHJkM0RVgqK1ZCOU0qA68BLkmIEGKnaWmoY4RwByk+I0Z1SEp1QitMMWUrbphNAP//ACv/8AKmA5AEJgDBAAAABwObALkAsP//ACv/8AKmA5QEJgDBAAAABwOZALMAsP//ACv/BwKmAtYEJgDBAAAABwOjAQUAAP//ACv/8AKmA38EJgDBAAAABwOUAQ4AsP//ACv/8AKmA3YEJgDBAAAABwOeAMAAsP//ABP/YgKyA5AEJgABAAAAJwO5AP0AAAAHA5sApACw//8AEwAAArIDhgQmAAEAAAAHA7cAlwCw//8AE/9iArICxgQmAAEAAAAHA7kA/QAA//8AK//wAq4DhgQmABoAAAAHA7gBCwCw//8AUP9iAjYDlAQmACQAAAAnA7kA3AAAAAcDmQB7ALD//wBQAAACNgOGBCYAJAAAAAcDtwB0ALD//wBQAAACNgOGBCYAJAAAAAcDuADXALD//wBQ/2ICNgLGBCYAJAAAAAcDuQDcAAD//wAr//ACpgOGBCYANwAAAAcDuAEOALD////sAAABNgOGBCYAQgAAAAcDt//FALD//wBPAAAA1AOGBCYAQgAAAAcDuAAoALD//wBQ/2IA0gLGBCYAQgAAAAYDuSsA//8AK/9iAtADlAQmAGAAAAAnA7kBGAAAAAcDmQC4ALD//wAr//AC0AOGBCYAYAAAAAcDtwCxALD//wAr/2YC0ANZBCYAYAAAACcDoQG2ALAABwOiAR0AAP//AEH/8AJ6A4YEJgCKAAAABwO3AJEAsP//AEH/YgJ6AsYEJgCKAAAABwO5APgAAP//AEH/ZgLQA1kEJgCKAAAAJwOhAdgAsAAHA6IA/QAA//8AJQAAA7oDhgQmAJ4AAAAHA7cBJACw////+QAAAmwDhgQmAKQAAAAHA7cAZwCw////+f9iAmwCxgQmAKQAAAAHA7kAzQAA//8AGwAAAiYDhgQmAKwAAAAHA7gAwACw//8AKwAAAZ4DhgQmALcAAAAHA7cAGACw//8AKwAAAZ4DhgQmALcAAAAHA7gAewCw//8AK/9iAZ4CxgQmALcAAAAGA7l/AP//ACv/8AKmA4YEJgDBAAAABwO4AQ8AsP//ABMAAARjAsYEJgABAAAABwC3AsUAAP//AEH/8ARYAsYEJgCKAAAABwC3ArsAAAACACf/9AI1AiIAJQAxAABXIiY1NDY3NzQmIyIGByc2NjMyFhUVFBYzMxUGBiMiJiY1Fw4CJzI2NjU1BwYGFRQW4VRmVlixNDMuNQqCEHxjcnUPDxEGGw4hNBwLCDVQGCs+IoorJSkMTUVFThEjOTkrKAZVW3NrwhUQXQICFTUuCCM3Hl0iPCkeHAkjHB8iAP//ACf/9AI1At4EJgDjAAAABwOWAMEAAP//ACf/9AI1AuAEJgDjAAAABgObZAD//wAn//QCNQNfBCYA4wAAAAYDq2QA//8AJ/9mAjUC4AQmAOMAAAAnA6IAuwAAAAYDm2QA//8AJ//0AjUDXwQmAOMAAAAGA6xkAP//ACf/9AI1A3YEJgDjAAAABgOtZAj//wAn//QCNQN+BCYA4wAAAAYDrmQA//8AJ//0AjUC5AQmAOMAAAAGA5pdAP//ACf/9AI1AuQEJgDjAAAABgOZXQD//wAn//QCNQM9BCYA4wAAAAYDr18A//8AJ/9mAjUC5AQmAOMAAAAnA6IAuwAAAAYDmV0A//8AJ//0AjUDPQQmAOMAAAAGA7BfAP//ACf/9AI1A0wEJgDjAAAABgOxXwD//wAn//QCNQNuBCYA4wAAAAYDsl4A//8AJ//0AjUCzwQmAOMAAAAGA5NYAP//ACf/ZgI1AiIEJgDjAAAABwOiALsAAP//ACf/9AI1At4EJgDjAAAABgOVdwD//wAn//QCNQL5BCYA4wAAAAcDnwCoAAD//wAn//QCNQLGBCYA4wAAAAYDnmsA//8AJ/8pAlkCIgQmAOMAAAAHA6YBZAAA//8AJ//0AjUDBAQmAOMAAAAHA5wAmAAA//8AJ//0AjUC5AQmAOMAAAAGA51UAAAEACf/9AOKAiIAGQAlAD0ARAAAVyImNTQ2Njc3NCYjIgYHJzY2MzIWBwcOAic+AjU1BwYGFRQWBSImJjU0NjYzMhYWFRUhFhYzMjY3FwYGAzMmJiMiBuJSaS1PMrE0NC81CIIQe2JxegI3DEBiGSU5IIouIiwBt092QEB0T0xzPv6FBEU5KzgMgxaB3fYEQTMzQwxLRzVBJggdPjouJQZUXHF0mzdOKVwCHzorGhYHJxsgI1pFflRUfUZEgFodRkcnIwhOWgFJQT9CAAACAEb/9AJGAsYAEgAgAABFIiYnByMRMxU2NjMyFhYVFAYGJzI2NTQmIyIGBhUUFhYBZThTFwN6gBZSN0VlNzdlYjdCQTcpOx8fOgwwK08CxvwlM0V9VVV9RWhdUlNcKU44Nk8qAAABACf/9AInAiIAHQAARSImJjU0NjYzMhYWFwcmJiMiBhUUFjMyNjcXDgIBLlB2QUF2UERqQwiECD8uPkREPi8/B4QIQmoMRX5UVH1GMFlABzM1XVJTXDY5BkBeMwD//wAn//QCJwLeBCYA/AAAAAcDlgDNAAD//wAn//QCJwLkBCYA/AAAAAYDmmkA//8AJ/8cAicCIgQmAPwAAAAHA6UAgwAA//8AJ//0AicC5AQmAPwAAAAGA5lpAP//ACf/9AInAs8EJgD8AAAABwOUAMQAAAACACf/9AInAsYAEgAgAABFIiYmNTQ2NjMyFhc1MxEjJwYGJzI2NjU0JiYjIgYVFBYBBERjNjZkQzhVFoB6AxZYESg3HR03KDpFRQxEflVVfkQuKvz9Ok8rMGgoTzg5TihdUlBfAP//ACf/9ALmAsYEJgECAAAABwOYAiUAAP//ACf/9AJpAsYEJgECAAAABwOnALEBHgAEACf/9AI0AtIAAwAOAB4AKgAAUyclFwM0JiYnNx4DFQEiJiY1NDY2MzIeAhUUBicyNjU0JiMiBhUUFukaAUgacTd6ZCJhilUn/vpTdj4+dlM3X0goiX0+Q0M+PkREAf5Dg0T+nmuUUQhcCk59nlv+8DxxTU5wPCtGTySFi2ZPS0FNTkZFTwAAAgAn//QCJwIiABcAHgAARSImJjU0NjYzMhYWFRUhFhYzMjY3FwYGAzMmJiMiBgEtUHZAQHVOTHM+/oUERTkrOQuDFoHd9wRCMzNDDEV+VFR9RkSAWh1GRycjCE5aAUlBP0IA//8AJ//0AicC3AQmAQYAAAAHA5YAzf/+//8AJ//0AicC4gQmAQYAAAAGA5pp/v//ACf/9AInAuIEJgEGAAAABgOZaf7//wAn//QCPwM7BCYBBgAAAAYDr2r+//8AJ/9mAicC4gQmAQYAAAAnA6IAzQAAAAYDmWn+//8AJ//0AicDOwQmAQYAAAAGA7Bq/v//ACf/9AInA0oEJgEGAAAABgOxav7//wAn//QCJwNsBCYBBgAAAAYDsmn+//8AJ//0AicCzQQmAQYAAAAGA5Nk/v//ACf/9AInAs0EJgEGAAAABwOUAMT//v//ACf/ZgInAiIEJgEGAAAABwOiAM0AAP//ACf/9AInAtwEJgEGAAAABwOVAIL//v//ACf/9AInAvcEJgEGAAAABwOfALP//v//ACf/9AInAsQEJgEGAAAABgOedv4AAwAn/ykCJwIiABUALQA0AABFIiY1NDY3NxcHBgYVFBYzMjY3FwYGJyImJjU0NjYzMhYWFRUhFhYzMjY3FwYGAzMmJiMiBgF+MzcYFVhcVxEPDwwNFwgbDTdvUHZAQHVOTHM+/oUERTkrOQuDFoHd9wRCMzND1y8qIDMYYwppFCIPDg4HBkYKEMtFflRUfUZEgFodRkcnIwhOWgFJQT9C//8AJ//0AicC4gQmAQYAAAAGA51f/gACACf/9AInAiIAFwAeAABBMhYWFRQGBiMiJiY1NSEmJiMiBgcnNjYTIxYWMzI2ASJQdUBAdE9McUABfANGOio4DIMWgd33BEIyNUICIkV+VFR+RUSAWh1HRiYkCE5a/rdBP0IAAgAzAAABiwLGAAsADwAAcxE0NjMzFSMiBhURAzUhFX9PVWhQHx3MAVECK0hTYyAf/dwBs2NjAAACACf/XgImAiIAIAAtAABFIiYmJzcWFjMyNjU1BgYjIiYmNTQ2NjMyFhc1MxEUBgYDMjY3NiYmIyIGFRQWASpGZD0MhAoxNDtAE1Q0Qmc6OWZCOlQTfT9xTjlEAQEfOSc7QUOiJkUtCR4iNThEJy9BdU1NdUM0K1P+GUReLwEgVUsyRydXSUlXAP//ACf/XgImAuAEJgEZAAAABgObbgD//wAn/14CJgLkBCYBGQAAAAYDmmgA//8AJ/9eAiYC5AQmARkAAAAGA5loAP//ACf/XgImAxoEJgEZAAAABwOgAMkAAP//ACf/XgImAs8EJgEZAAAABwOUAMMAAP//ACf/XgImAsYEJgEZAAAABgOedQAAAwAn/14CaAIiAAMAJAAxAABlNSEVASImJic3FhYzMjY1NQYGIyImJjU0NjYzMhYXNTMRFAYGAzI2NzYmJiMiBhUUFgEIAWD+wkZkPQyECjE0O0ATVDRCZzo5ZkI6VBN9P3FOOUQBAR85JztBQ/BSUv5uJkUtCR4iNThEJy9BdU1NdUM0K1P+GUReLwEgVUsyRydXSUlXAAABAEYAAAITAsYAFgAAcxEzESM+AjMyFhYVESMRNCYjIgYVEUaAEAgwRio7USmALC80PgLG/tYuOx0zXDz+qQE4QUFEQf7LAP//AAIAAAITAsYEJgEhAAAABwOn/5YBHv///+oAAAITA4AEJgEhAAAABwOZ/8MAnP//AEQAAADJAs8EJgElAAAABgOUHQAAAQBGAAAAxgIWAAMAAHMRMxFGgAIW/er//wBGAAABCgLeBCYBJQAAAAYDliUA////6QAAASQC5AQmASUAAAAGA5nBAP//AA4AAAD/As8EJgElAAAABgO25gD//wBEAAAAyQLPBCYBJQAAAAYDlB0A//8ARP9mAMkCzwQmASUAAAAmA5QdAAAGA6ImAP//AAIAAADGAt4EJgElAAAABgOV2wD//wAzAAAA2wL5BCYBJQAAAAYDnwwA////9gAAARcCxgQmASUAAAAGA57PAP//ABz/KQDrAs8EJgElAAAAJgOUHQAABgOm9QD////fAAABLQLkBCYBJQAAAAYDnbgA//8ARP9qAeYCzwQmASUAAAAmA5QdAAAnATIA9wAAAAcDlAE6AAD////9/2oA8ALPBCYBMgAAAAYDlEQAAAH//f9qAO0CFgALAABHNTMyNjURMxEUBiMDNR0egEpalmMZIgIO/e5SSAD////9/2oBMQLeBCYBMgAAAAYDlkwA/////f9qAUsC5AQmATIAAAAGA5noAAABAEYAAAJGAsYACwAAcxEzETczBxMjJwcVRoDbntHYkJxUAsb+X/He/sjsWZP////pAAACRgN4BCYBNQAAAAcDmv/BAJT//wBG/wcCRgLGBCYBNQAAAAcDowDAAAAAAQBGAAABFQLGAAsAAHMiJjURMxEUFjMzFcY6RoAVEyc8QgJI/cUUFGP//wBGAAABFQNyBCYBOAAAAAcDlgAlAJT//wBGAAABigLGBCYBOAAAAAcDmADIAAD//wBG/wcBFQLGBCYBOAAAAAYDozwA//8ABAAAARsCxgQmATgAAAAGA6ncAwABAEYAAAM2AiIAKQAAcxEzFyc+AjMyFhcjPgIzMhYWFREjETQmIyIGBhURIxE0JiMiBgYVEUZ0BAwJLUEnRFQLEQksQyo3UCuALS4fLBd3KDEfKxkCFoMGKz0hTUMvPyIvWkL+qQE2QkIgPSv+zgEyQkYgPSv+zgABAEYAAAITAiIAFwAAcxEzFyc+AjMyFhYVESMRNCYmIyIGFRFGdAUPCDJIKztRKoASKSIzPQIWlgY4RCA0Wzz+qQEuLT4hSET+0gD//wBGAAACEwLeBCYBPgAAAAcDlgDMAAD//wBGAAACEwLkBCYBPgAAAAYDmmgA//8ARv8HAhMCIgQmAT4AAAAHA6MAuAAA//8ARgAAAhMC5AQmAT4AAAAGA51eAAACAEb/agITAiIADAAkAABFNTMyNjU1MxUUBgYjJREzFyc+AjMyFhYVESMRNCYmIyIGFREBEkMdIYAoSTL+1nQFDwgySCs7USqAEikiMz2WXCEdaXEqQyWWAhaWBjhEIDRbPP6pAS4tPiFIRP7SAAIAJ//0AjQCIgAPABsAAEUiJiY1NDY2MzIWFhUUBgYnMjY1NCYjIgYVFBYBLk93QUF3T092QUF2Tz5DQz4+REQMRX5UVX1FRX1VVH5FaFxTUl1dUlNcAP//ACf/9AI0At4EJgFEAAAABwOWAM0AAP//ACf/9AI0AuQEJgFEAAAABgOZaQD//wAn//QCPwM9BCYBRAAAAAYDr2oA//8AJ/9mAjQC5AQmAUQAAAAnA6IAzQAAAAYDmWkA//8AJ//0AjQDPQQmAUQAAAAGA7BqAP//ACf/9AI0A0wEJgFEAAAABgOxagD//wAn//QCNANuBCYBRAAAAAYDsmkA//8AJ//0AjQCzwQmAUQAAAAGA5NkAP//ACf/ZgI0AiIEJgFEAAAABwOiAM0AAP//ACf/9AI0At4EJgFEAAAABwOVAIIAAP//ACf/9AI0AvkEJgFEAAAABwOfALMAAP//ACf/9AI/AqkEJgFEAAAABwOhAUcAAP//ACf/9AI/At4EJgFEAAAAJwOhAUcAAAAHA5YAvwAA//8AJ/9mAj8CqQQmAUQAAAAnA6EBRwAAAAcDogDNAAD//wAn//QCPwLeBCYBRAAAACcDoQFHAAAABgOVdAD//wAn//QCPwL5BCYBRAAAACcDoQFHAAAABwOfAKUAAP//ACf/9AI/AuQEJgFEAAAAJwOhAUcAAAAGA51RAP//ACf/9AI0At4EJgFEAAAAJwOWAIMAAAAHA5YBJAAA//8AJ//0AjQCxgQmAUQAAAAGA552AP//ACf/8gI0AiQEJgFEAAAABgOqFgL//wAn//QCNALkBCYBRAAAAAYDnV8A//8AJ//0A7ECIgQmAUQAAAAHAQYBigAAAAIARv9qAkYCIgAVACMAAFcRMxcnNjYzMhYWFRQGBiMiJiYnNxE3MjY1NCYjIgYGFRQWFkZ7Aw0UWz1MZTIzZUwoRTEKDH46Q0M6JzgfHjmWAqxyBjs9TH5NTX5MHDQjCv758l1SUl0nTjo6TicAAgBG/2oCPwLGABIAIgAAVxEzFTY2MzIWFhUUBgYjIiYnFTcyNjY1NCYmIyIGBhUUFhZGghVHM01nNDRnTTBIF3UsNxsbNywsOBoaOJYDXOUfIkx+TU1+TCIeyvgvTiwuTi8wTS4rTjAAAAIAJ/9qAicCIgAVACMAAEUjERcOAiMiJiY1NDY2MzIWFwc3MwMyNjY1NCYmIyIGFRQWAieADAoxRShMZTMyZUw9XBMNA3v+KDgeHzgnOkNDlgEHCiM0HEx+TU1+TD07BnL+RidOOjpOJ11SUl0AAQBGAAABcgIWAA8AAHMRMxcnNjYzMxUjIgYGFRFGeAULDEM6MTIpNhsCFpQCTUVuGDMp/sz//wBGAAABcgLeBCYBXgAAAAYDlnsA//8APgAAAXkC5AQmAV4AAAAGA5oXAP//ADn/BwFyAhYEJgFeAAAABgOjEQAAAQAn//QCAgIiACwAAEUiJiYnNxYWMzI2NTQmJicuAjU0NjMyFhYXBy4CIyIGFRQWFhceAhUUBgEfUWs4BIMHNjktLxExL1FcJXNvTWMzBIIBFiwkLS8TLihSYCl7DC5SNAYqLh0fEhgSCQ4pPi5LXTFRMgYZKBckHhUcEQcMKj8sTVP//wAn//QCAgLeBCYBYgAAAAcDlgC0AAD//wAn//QCAgLkBCYBYgAAAAYDmlAA//8AJ/8cAgICIgQmAWIAAAAGA6VwAP//ACf/9AICAuQEJgFiAAAABgOZUAD//wAn/wcCAgIiBCYBYgAAAAcDowCmAAAAAQBGAAACVwLQACoAAHMRNDY2MzIWFRQGByceAhUUBiMjNTMyNjU0JiYjIzUzMjY1NCYjIgYVEUY9cE5vel1QAUJiN42BQkBESCFBMS8pNDszNThDAdxNbTpmWERXBhECMVI2XWpuMzMjLxlrMyspMUc//iQAAAIALQAAAY4CkwALAA8AAGEiJjURMxEUFjMzFQE1IRUBHFBLgCAiS/6fAWFKTwH6/hIlHWMBs2NjAAADAC0AAAGOApMACwAPABMAAGEiJjURMxEUFjMzFQE1IRUFNSEVARxQS4AgIkv+nwFh/qIBUkpPAfr+EiUdYwGzY2O+UVEAAwAtAAABwwMOAAMADwATAABBNzMHAyImNREzERQWMzMVATUhFQE6HWw2cVBLgCAiS/6fAWECLOLi/dRKTwH6/hIlHWMBs2NjAP//AC3/HAGOApMEJgFpAAAABgOlUQD//wAt/wcBjgKTBCYBaQAAAAcDowCHAAAAAQBG//QCDgIWABQAAFciJjURMxEUFjMyNjURMxEjJxcGBvZRX4AtLjQ5gHUDEAxaDGtfAVj+yEM/RUIBM/3qkwVMTv//AEb/9AIOAt4EJgFuAAAABwOWAMcAAP//AEb/9AIOAuAEJgFuAAAABgObaQD//wBG//QCDgLkBCYBbgAAAAYDmWMA//8ARv/0Ag4CzwQmAW4AAAAGA5NdAP//AEb/ZgIOAhYEJgFuAAAABwOiAMcAAP//AEb/9AIOAt4EJgFuAAAABgOVfAD//wBG//QCDgL5BCYBbgAAAAcDnwCtAAD//wBG//QCZwKpBCYBbgAAAAcDoQFvAAD//wBG//QCZwLeBCYBbgAAACcDoQFvAAAABwOWAMMAAP//AEb/ZgJnAqkEJgFuAAAAJwOhAW8AAAAHA6IAxwAA//8ARv/0AmcC3gQmAW4AAAAnA6EBbwAAAAYDlXgA//8ARv/0AmcC+QQmAW4AAAAnA6EBbwAAAAcDnwCpAAD//wBG//QCZwLkBCYBbgAAACcDoQFvAAAABgOdVQD//wBG//QCDgLeBCYBbgAAACcDlgB8AAAABwOWAR4AAP//AEb/9AIOAsYEJgFuAAAABgOecAD//wBG/ykCMgIWBCYBbgAAAAcDpgE9AAD//wBG//QCDgMEBCYBbgAAAAcDnACdAAD//wBG//QCDgLkBCYBbgAAAAYDnVEAAAEAFQAAAjMCFgAGAABzAzMTEzMD2MOHiIiHwwIW/msBlf3qAAEAFQAAAzICFgAMAABzAzMTEzMTEzMDIwMDtqGDaGtwbGiDoYRqaQIW/nsBhf57AYX96gFm/pr//wAVAAADMgLeBCYBggAAAAcDlgFDAAD//wAVAAADMgLkBCYBggAAAAcDmQDfAAD//wAVAAADMgLPBCYBggAAAAcDkwDaAAD//wAVAAADMgLeBCYBggAAAAcDlQD5AAAAAQAuAAACRgIWAAsAAHMTAzMXNzMDEyMnBy7AuYt6eI24v4t/gAEQAQa2tv75/vHAwAABABX/agIlAhYAEAAAVzUzMjY3NyMDMxMTMwMGBiNsRBoZBw8lv4WGgIXREkE6lmMQEyUCAf53AYn9sjIs//8AFf9qAiUC3gQmAYgAAAAHA5YAvQAA//8AFf9qAiUC5AQmAYgAAAAGA5lZAP//ABX/agIlAs8EJgGIAAAABgOTVAD//wAV/2oCJQIWBCYBiAAAAAcDogFVAAT//wAV/2oCJQLeBCYBiAAAAAYDlXIA//8AFf9qAiUC+QQmAYgAAAAHA58AowAA//8AFf9qAiUC5AQmAYgAAAAGA51PAAABADIAAAIFAhYACQAAczUBITUhFQEhFTIBNf7XAcD+yAE/agFJY2r+t2MA//8AMgAAAgUC3gQmAZAAAAAHA5YAvQAA//8AMgAAAgUC5AQmAZAAAAAGA5pZAP//ADIAAAIFAs8EJgGQAAAABwOUALUAAAABAEYBZAC8AsYABQAAUwM1MxUDUw12DQFkAQReXv78//8ARv8HARUCxgQmATgAAAAGA6MrAP//AEb/BwITAiIEJgE+AAAABwOjALgAAAACACL/9AIBAiIAGwAnAABXIiY1NDY3NzQmIyIGByc2NjMyFhURIycXDgInMjY2NTUHBgYVFBbbU2ZWWLE0My41CoIQfGNydW4GCwgzUBcrPiKKKyUpDE1FRU4RIzk5KygGVVtza/68ewYmOiFdIjwpHhwJIxwfIv//ACL/9AIBAt4EJgGXAAAABwOWALcAAP//ACL/9AIBAuAEJgGXAAAABgObWQD//wAi//QCAQNfBCYBlwAAAAYDq1kA//8AIv9mAgEC4AQmAZcAAAAnA6IAtgAAAAYDm1kA//8AIv/0AgEDXwQmAZcAAAAGA6xZAP//ACL/9AIBA34EJgGXAAAABgOuWQD//wAi//QCAQLkBCYBlwAAAAYDmlMA//8AIv/0AgEC5AQmAZcAAAAGA5lTAP//ACL/9AIpAz0EJgGXAAAABgOvVAD//wAi/2YCAQLkBCYBlwAAACcDogC2AAAABgOZUwD//wAi//QCCwM9BCYBlwAAAAYDsFQA//8AIv/0AgEDbgQmAZcAAAAGA7JTAP//ACL/9AIBAs8EJgGXAAAABgOTTgD//wAi/2YCAQIiBCYBlwAAAAcDogC2AAD//wAi//QCAQLeBCYBlwAAAAYDlWwA//8AIv/0AgECxgQmAZcAAAAGA55gAP//ACL/KQIlAiIEJgGXAAAABwOmATAAAP//ACL/9AIBAwQEJgGXAAAABwOcAI0AAP//ACL/9AIBAuQEJgGXAAAABgOdSQAAAgAn//QCJwIiABQAJAAARSImJjU0NjYzMhYXNTMRIycXDgInMjY2NTQmJiMiBgYVFBYWAQRJYjIxY0k6UxaAegQNDDFHBy41GRk2LSs5Gxs5DEp/Tk5+Sy4qTP3qeQwmNh1oL1EvMk8uL08xLlEw//8AJ//0AicC3gQmAasAAAAHA5YAygAA//8AJ//0AicC4AQmAasAAAAGA5ttAP//ACf/9AInA18EJgGrAAAABgOrbQD//wAn/2YCJwLgBCYBqwAAACcDogDCAAAABgObbQD//wAn//QCJwNfBCYBqwAAAAYDrG0A//8AJ//0AicDfgQmAasAAAAGA65tAP//ACf/9AInAuQEJgGrAAAABgOaZgD//wAn//QCJwLkBCYBqwAAAAYDmWYA//8AJ//0Aj0DPQQmAasAAAAGA69oAP//ACf/ZgInAuQEJgGrAAAAJwOiAMIAAAAGA5lmAP//ACf/9AInAz0EJgGrAAAABgOwaAD//wAn//QCJwNuBCYBqwAAAAYDsmcA//8AJ//0AicCzwQmAasAAAAGA5NhAP//ACf/ZgInAiIEJgGrAAAABwOiAMIAAP//ACf/9AInAt4EJgGrAAAABwOVAIAAAP//ACf/9AInAsYEJgGrAAAABgOedAD//wAn/ykCSwIiBCYBqwAAAAcDpgFVAAD//wAn//QCJwMEBCYBqwAAAAcDnAChAAD//wAn//QCJwLkBCYBqwAAAAYDnV0AAAEAUAAAANACxgADAABzETMRUIACxv06//8AUAAAARQDjgQmAb8AAAAHA5YALwCw//8AUAAAAYoCxgQmAb8AAAAHA5gAyP/8//8AQv8HANACxgQmAb8AAAAGA6MbAP//AAQAAAEcAsYEJgG/AAAABgOp3AP//wAn/2ICNQLgBCYA4wAAACcDuQC2AAAABgObZAD//wAn/2ICNQLkBCYA4wAAACcDuQC2AAAABgOZXQD//wAn//QCNQLWBCYA4wAAAAYDt1YA//8AJ/9iAjUCIgQmAOMAAAAHA7kAtgAA//8AJ//0AicC1gQmAPwAAAAHA7gAxQAA//8AJ/9iAicC4gQmAQYAAAAnA7kAyAAAAAYDmWn+//8AJ//0AicC1AQmAQYAAAAGA7di/v//ACf/9AInAtQEJgEGAAAABwO4AMX//v//ACf/YgInAiIEJgEGAAAABwO5AMgAAP//ACf/XgImAtYEJgEZAAAABwO4AMQAAP//AEUAAADJAtYEJgElAAAABgO4HQD////iAAABKwLWBCYBJQAAAAYDt7oA//8ARQAAAMkC1gQmASUAAAAGA7gdAP//AEX/YgDJAtYEJgElAAAAJgO4HQAABgO5IQD//wAc/ykA6wLWBCYBJQAAACYDuB0AAAYDpvUA//8ARf9qAecC1gQmASUAAAAmA7gdAAAnATIA9wAAAAcDuAE7AAD////9/2oA8ALWBCYBMgAAAAYDuEQA//8AJ/9iAjQC5AQmAUQAAAAnA7kAyAAAAAYDmWkA//8AJ//0AjQC1gQmAUQAAAAGA7diAP//ACf/ZgI/AqkEJgFEAAAAJwOhAUcAAAAHA6IAzQAA//8ARv/0Ag4C1gQmAW4AAAAGA7dcAP//AEb/YgIOAhYEJgFuAAAABwO5AMIAAP//AEb/ZgJnAqkEJgFuAAAAJwOhAW8AAAAHA6IAxwAA//8AFQAAAzIC1gQmAYIAAAAHA7cA2AAA//8AFf9qAiUC1gQmAYgAAAAGA7dSAP//ABX/ZgIlAhYEJgGIAAAABwO5AVUABP//ADIAAAIFAtYEJgGQAAAABwO4ALUAAP//ACL/YgIBAuAEJgGXAAAAJwO5ALEAAAAGA5tZAP//ACL/YgIBAuQEJgGXAAAAJwO5ALEAAAAGA5lTAP//ACL/9AIBAtYEJgGXAAAABgO3TAD//wAi/2ICAQIiBCYBlwAAAAcDuQCxAAD//wAn/2ICJwLgBCYBqwAAACcDuQC9AAAABgObbQD//wAn/2ICJwLkBCYBqwAAACcDuQC9AAAABgOZZgD//wAn//QCJwLWBCYBqwAAAAYDt18A//8AJ/9iAicCIgQmAasAAAAHA7kAvQAA//8AMwAAAtMCxgQmARgAAAAHARgBSAAA//8AMwAAAlgCzwQmARgAAAAnASUBjwAAAAcDlAGsAAD//wAzAAACsgLGBCYBGAAAAAcBOAGdAAD//wAtAAAC5gKTBCYBaQAAAAcBaQFYAAAAAgAoAXgBiALWACQALwAAUyImNTQ2Nzc0JiMiBgcnNjYzMhYVFRQWMzMVBgYjIiYmNRcGBicyNjU1BwYGFRQWojdDOzdrHRkYHQRoCVNFUE0KCQkFFQ4TJBUHCD4dISxHFhYTAXgvKy4xCxYeIBgWBDg4R0VyDgtDAgIOIiEGICtCJiMSEAUVEBARAAACACgBeAGNAtYACwAXAABTIiY1NDYzMhYVFAYnMjY1NCYjIgYVFBbbU2BgU1JgYFIjJSUjJCUlAXhfUFBfYE9QX0s0MC81NS8wNAD//wATAAACsgLGBAYAAQAAAAIAUAAAAmoCxgANABYAAHMRIRUhNxUzMhYVFAYjJzMyNjU0JiMjUAHT/nM8kX2Kin2Ri0JFRUKLAsZxPNN4aGh2cTc2NjgA//8AUAAAAoECxgQGABkAAAABAFAAAAIcAsYABgAAcxEhFSE3EVABzP56PALGcTz9bwD//wBQAAACHAOOBCYB8AAAAAcDlgDPALAAAQBQAAACHANhAAgAAHMRIQc1MxEhEVABhz2C/rYCxjzX/vT9qwACACgAAAJYAsYAAwAKAABTNSEVAREhFSE3ESgBpv6+Acz+ejwBH2ho/uECxnE8/W8AAAIAJP9qAvoCxgAOABUAAFcRMzY2NxMhETMRIzUhFRMhESMDBgYkVxQbBTQBw1SC/i5YASbSKgYVlgEHFkIuAc/9q/75lpYBBwHk/pktPgD//wBQAAACNgLGBAYAJAAA//8AUAAAAjYDjgQmACQAAAAHA5UAmgCw//8AUAAAAjYDfwQmACQAAAAHA5MAdgCwAAMADQAAA8ECxgAFAAsADwAAYQEBMwEBIQEBMwEBIREzEQMo/u8BB5n+7QEd/EwBHf7tmQEH/u8BAIIBYwFj/p3+nQFjAWP+nf6dAsb9OgAAAQAk//ACVQLWAC8AAEUiJiYnNxYWMzI2NTQmIyM1MzI2NTQmIyIGByc+AjMyFhYVFAYGBzUeAhUUBgYBQFZ+RQOFBUhLRUhDO29vPj5CTE1EBYQGQnpaWXpAK1Q8PFQtP3oQN2FABTI6NjY2M2YqNi08ODIIPF84N105M0coBRAGKEg2PGE5AAEAUAAAApwCxgAJAABhIxEBIxEzEQEzApyC/tKcggExmQIH/fkCxv3qAhb//wBQAAACnAOQBCYB+gAAAAcDkgCgALAAAgBNAAACmQOOAAkADQAAYSMRASMRMxEBMyUnMxcCmYL+0pyCATGZ/qdagD0CB/35Asb96gIWO42NAAIAUAAAApACxgAFAAkAAGEBATMBASERMxEB8/7OASid/ssBP/3AggFjAWP+nf6dAsb9Ov//AFAAAAKQA44EJgH9AAAABwOWAPwAsAABADcAAAKRAsYAEQAAczUzMjY2NxMhESMRIwMOAiM3GREYEAM0AdGB4ioGIj40dAweGwIN/ToCVf5hRk8h//8AUAAAAzYCxgQGAFkAAP//AFAAAAJ/AsYEBgA/AAD//wAr//AC0ALWBAYAYAAAAAEAUAAAAn8CxgAHAABzESERIxEhEVACL4P+1gLG/ToCVf2r//8AUAAAAmwCxgQGAHcAAP//ACv/8AKuAtYEBgAaAAD//wAAAAACMQLGBAYAhfUAAAIAEwAAAoYCxgALABAAAHM1MzI2NxMzAQYGIzcDMxMHdGQXGwnriP72FT03C+uIvx9xDxYCMP2YMC7MAfr+WVMA//8AEwAAAoYDkAQmAgcAAAAHA5IAfwCwAAMAK//wA0kC1gARACMAJwAAZSImJjU0NjYzMzIWFhUUBgYjNTI2NjU0JiYjIyIGBhUUFhYzFREzEQF8dpZFRZZ2e3iURkaUeE5YJSVYTntNWCYmWE17SUqAUFCASkqAUFCASnEqTDMzTCoqTDMzTCrKAub9Gv//AA0AAAKHAsYEBgCjAAAAAgBQ/2oC1wLGAAUADQAARTUjNTMRATMRIREzESECVDi7/XmCASqD/dGWlnH++QNc/asCVf06AAABADYAAAJyAsYAFwAAYREXDgIjIiYmNREzFRQWMzI2NjcRMxEB8CIRPlw+TW05gj9ELEQzEoIBXCQSJRktX0oBCPY/NxIcEAEu/ToAAQBQAAADhALGAA0AAHMRMxEnIREzESEHETMRUII8AROCARM8ggLG/W88AlX9qzwCkf06AAIAUP9qA9sCxgAFABMAAEU1IzUzESURMxEnIREzESEHETMRA1k5u/x1gjwBE4IBEzyClpZx/vmWAsb9bzwCVf2rPAKR/ToAAAIAUP9qAn8CxgAHAAsAAHMRMxEhETMRBTUzFVCCASqD/q14Asb9qwJV/TqWtrYAAAIAUAAAAmwCxgAKABMAAFMzFTMyFhUUBiMhExUzMjY1NCYjUIKRfYyMff7tgotCR0dCAsbsfHJxewFp+Dw/QTwA//8AUAAAAzQCxgQmAhAAAAAHAEICYgAAAAIAKAAAAvQCxgANABYAAHMRFyM1IRUzMhYVFAYjJzMyNjU0JiMj2D3tATKRfYyMfZGLQkdHQosCkTxx7HxycXtxPD9BPAACADcAAAQyAsYAEQAjAABhNzMyNjU0JiMjNTMyFhUUBiMhNTMyNjY3EyERIxEjAw4CIwJQILNCR0dCs7l9jIx9/Q4ZERgQAzQB0YHiKgYiPjRxPD9BPHF8cnF7dAweGwIN/ToCVf5hRk8hAAACAFAAAAQZAsYAEQAhAABhNzMyNjU0JiMjNTMyFhUUBiMhETMRJyEHETMRIxEXITcRAjciukQ8PES6wICAgID9N4I8AaI7goI7/l48cS89OjRxdGtvbgLG/q0rKwFT/ToBVyoq/qkA//8ANf/wAmcC1gQGAH4AAAACACv/8AK7AtYAHgAiAABFIiYmNTQ2NjMyFhcHJiYjIgYGFRQWFjMyNjcXDgITITUhAXhlllJSlmWHoReHDWFKPVkxMVk9TGMMiA5Vhwf+qgFWEFuncHGnXIt8B0tSP3RQUHQ9UlQGVXpCATxsAAIAJf/wArUC1gAeACIAAEUiJiYnNxYWMzI2NjU0JiYjIgYHJzY2MzIWFhUUBgYDNSEVAWlahlUPiA1jTDxZMTFZPEliDYgYoIhkllJSlsQBVRBCelUGVFI9dFBQdD9SSwd8i1yncXCnWwE8bGz//wBQAAAA0gLGBAYAQgAA//8AGAAAAQoDfwQmAEIAAAAHA7b/8QCw//8AN//wAigCxgQGAE4AAAACAAsAAAMLAsYAFwAbAABzETMRJz4CMzIWFhUVIzU0JiMiBgYHEQE1IRXPgiMTP1o8T205gj5FLEQzEv66AjECvP6iJBIlGS5eSvzqPzcTHA/+3gJVcXEABABQ//ADsQLWAAMABwAXACMAAHMRMxEDNTMVEyImJjU0NjYzMhYWFRQGBicyNjU0JiMiBhUUFlCCE7f8ZY9LS49lZY5MTI5lWV9fWVhgYALG/ToBLHJy/sRZpnNzp1pap3Nzpllxh3p6iYl6eocAAAMANgAAAlkCxgAMABAAGQAAYREjIiYmNTQ2NjMhESETFwMTMzUjIgYVFBYB15BSeUNDeVIBEv3dsH2fhI+PQUhIAQMwZExNZDL9OgErFv7rAXThNjs6NgACAAv/8AMIAsYAIgAmAABFIiYnNRYWMzI2NTQmIyIGBgcRIxEzESc+AjMyFhYVFAYGATUhFQH8EyYLDCMPQ0o/RiZCNRCCgiUTP1g4TnA8PXb9tgIxEAMBcQEDPEI+QxQfEf7kAq7+qSIVKRs6a0pLbTsCZXFxAAADACgAAALcAtYACgATABcAAHMRMxEzMhYVFAYjJzMyNjU0JiMjJTUhFcCClX2IiH2VjUNEREON/uYB7gLW/vV1cnFzcTg7PDrIZmYABAANAAAC8QLGABMAFwAdACAAAHMTNjYzITIWFxMjJyYmIyMiBgcHMxEzEQMDNSEVAyc3IQ1oEzwuARkvPBNogVAJGBzJGxgKULR9d/kCYvg4qf6tASY1MjI1/trqHBgXHeoBdf6LATYBH3Fx/uFaxQAAAwAr//AC0ALWABcAJwA3AABBIi4CIyIGBzc2NjMyHgIzMjY3FQYGAyImJjU0NjYzMhYWFRQGBicyNjY1NCYmIyIGBhUUFhYCAR9AQkMhIkAZARs8JCVEPzwdIzkZFDiqaZhRUZhpa5dRUZdrQVsxMVtBP1wxMVwBDRMaExwUdxEWExoUFhZ4DhP+41mmc3OnWlqnc3OmWXE9c1FRdD4+dFFRcz0AAAEAEwAAAt0C1gAPAABhATMTEz4CMzMVIyIGBwMBFP7/iMibEi1ALTMhGR4LygLG/cwBujM8G3EbIP3WAAQADf9qA+ECxgAFAAsAEQAVAABFNSM1MxEnAQEzAQEhAQEzAQEhETMRA14lqLn+7wEHmf7tAR38TAEd/u2ZAQf+7wEAgpaWcf75lgFjAWP+nf6dAWMBY/6d/p0Cxv06AAMAUP9qAq0CxgAFAAsADwAARTUjNTMRJwEBMwEBIREzEQIrJqi6/s4BKJ3+ywE//cCClpZx/vmWAWMBY/6d/p0Cxv06AAACAFD/agLYAsYABQAVAABFNSM1MxElETMRJyEHETMRIxEXITcRAlYmqP14gjwBojuCgjv+XjyWlnH++ZYCxv6tKysBU/06AVcqKv6pAP////kAAAJsAsYEBgCkAAAAAv/5AAACbALGAAMADAAAdzUhFQURAzMTEzMDEUoB0P7X+JKop5L4zmhozgEYAa7+0gEu/lL+6AACAA3/agKqAsYABQARAABFNSM1MxElEwMzFzczAxMjAwMCJyWo/WPv7ZiloZfs75emppaWcf75lgFkAWL///6g/poBA/79AAACADb/agLPAsYABQAdAABFNSM1MxEnERcOAiMiJiY1ETMVFBYzMjY2NxEzEQJNObvfIhE+XD5NbTmCP0QsRDMSgpaWcf75lgFcJBIlGS1fSgEI9j83EhwQAS79OgAAAQBQAAACjALGABcAAFMRJz4CMzIWFhURIzU0JiMiBgYHESMR0iIRPlw+TW05gj9ELEQzEoICxv6kJBIlGS1fSv749j83EhwQ/tICxgD//wBQAAAA0gLGBAYAQgAA//8AK//wArwC1gQGADUAAP//AFAAAAKcA3YEJgH6AAAABwOeALUAsAADACv/8ALQAtYAAwATACMAAFM1IRUBIiYmNTQ2NjMyFhYVFAYGJzI2NjU0JiYjIgYGFRQWFmQCNP7laZhRUZhpa5dRUZdrQVsxMVtBP1wxMVwBLWxs/sNZpnNzp1pap3NzpllxPXNRUXQ+PnRRUXM9AP//ABMAAAKGA3YEJgIHAAAABwOeAJQAsP//ACsAAAGeAsYEBgC3AAD//wArAAABngN/BCYAtwAAAAcDtgBEALD//wArAAABngLGBAYAtwAA//8AUAAAAjYDhgQmACQAAAAHA7cAegCw//8AHQAAAQUDhgQmAEIAAAAHA7r/9gCw//8AKwAAAZ4DhgQmALcAAAAHA7oASQCw//8AJ//0AjUCIgQGAOMAAAACACv/9AIqAsYAIgAwAABFIiY1ND4CNz4CNzMOAgcOAxUnPgIzMhYWFRQGBicyNjU0JiMiBgYVFBYWASx/giFFbk0ZGwoCewMdR0A3SSsRCgcwSitEZzk8clA5QUE4JDggHTgMl51jg1ItDQQKEQ0wOB8JBxwwSzUCJjgfOm5QS249aERKSEgiQC4yPx0AAwBGAAACJQIWABAAGQAiAABzESEyFhYVFAYHNRYWFRQGIyczMjY1NCYjIzUzMjY1NCYjI0YBCkJVJ0c+S1FfY52OJigqKoh0KyYkJXwCFiJBLDVBAggDSDtKR2AfISAlVCMdHCEAAQBGAAABywIWAAYAAHMRIRUhNxFGAYX+uEMCFmQ7/hMA//8ARgAAAcsC3gQmAjkAAAAHA5YAqgAAAAEARgAAAcsCgAAIAABzESE1MxUhNxFGAQSB/r88AhZqzjz+EgAAAgAeAAAB/wIWAAMACgAAdzUhFQURIRUhNxEeAXr+4gGF/rhDy2VlywIWZDv+EwAAAgAa/5YCbgIWABAAGAAAdz4CNxMhESMRIwcOAwcHNSEVIzUhFUARJR4GHQFvf4UUBhofHguMAlR+/qhOCiRIPwET/gwBkLk2RiwZCZnOzmpq//8AJ//0AicCIgQGAQYAAP//ACf/9AInAtwEJgEGAAAABwOVAIL//v//ACf/9AInAs0EJgEGAAAABgOTZP4AAwAuAAADhQIWAAMACQAPAABhETMRMwMTMwMTISMTAzMTAZqA1uXdlefv/T6V7+eV3QIW/eoBCQEN/vP+9wEJAQ3+8wABACT/9AH9AiIAKgAARSImJzcWFjMyNjU0JiMjNTMyNjU0JiMiBgcnNjYzMhYWFRQGBzUWFhUUBgEQaXkKggUuNzUzKixYWSklLTU2LAWCCnRsTWYzTU1LVn0MXVMEJiokJCAlVx4fHyYgGwVIUilHLjg3CQ8GQkBHWAAAAQBGAAACDgIWAAkAAHMRMxETMxEjEQNGgMt9gMsCFv6uAVL96gFS/q7//wBGAAACDgLgBCYCQwAAAAYDkl0A//8ARgAAAg4C3gQmAkMAAAAGA5V/AAACAEYAAAJCAhYABQAJAABhAxMzAxMhETMRAanv55nx+f4EgQEJAQ3+9P72Ahb96v//AEYAAAJCAt4EJgJGAAAABwOWANMAAAABADL//AI0AhYADwAAVzUzMjY3EyERIxEjAwYGIzIYFBQDKgGVgKwiBzRDBGYTHgGD/eoBsv7KQEAAAQBGAAACjgIWAA4AAHMRMxMTMxEjERcDIwM3EUaUkJCUfxWKYIoVAhb+fgGC/eoBfQT+hwF5BP6DAAMARgAAAhQCFgADAAcACwAAcxEzETMRMxElNSEVRoDOgP5uAWMCFv3qAhb96uhkZAD//wAn//QCNAIiBAYBRAAAAAEARgAAAhQCFgAHAABzESERIxEjEUYBzoDOAhb96gGy/k4A//8ARv9qAkYCIgQGAVsAAP//ACf/9AInAiIEBgD8AAAAAQAnAAACEwIWAAcAAHMRIzUhFSMR3bYB7LYBsmRk/k4A//8AFf9qAiUCFgQGAYgAAP//ABX/agIlAuAEJgGIAAAABgOSTwAAAwAn/2oC+QLGABUAHAAjAABFNSImJjU0NjYzNTMVMhYWFRQGBiMVAxEiBhUUFjMyNjU0JiMBVV6HSUmHXnZeh0lJh152UlZWyFJWVlKWljp3W1l2O7CwO3ZZW3c6lgEAAUFMU1ROTlRTTAD//wAuAAACRgIWBAYBhwAAAAIARv+WAmACFgAFAA0AAEU1IzUzFQEzETMRMxEhAeAvr/3mgM6A/jJqamTOAoD+TgGy/eoAAAEARgAAAiUCFgAXAABhERcOAiMiJiY1NTMVFBYzMjY2NzUzEQGlKxM5Si8/WC6AMy0cMicKgAEIKxIfEiRPQci4NCcMFAvo/eoAAQBGAAADEAIWAA0AAHMRMxEnMxEzETMHETMRRoA84YDiPYACFv4SPAGy/k48Ae796gACAEb/lgNcAhYABQATAABFNSM1MxUlETMRJzMRMxEzBxEzEQLcL6/86oA84YDiPYBqamTOagIW/hI8AbL+TjwB7v3qAAIARv+WAhQCFgAHAAsAAHMRMxEzETMRBTUzFUaAzoD+2YACFv5OAbL96mqIiAACAEYAAAILAhYADAAVAABzETMVMzIWFhUUBgYjJzMyNjU0JiMjRoB0SFwtLVxIdG4vKCgvbgIWvCtONDROK2QlJCMm//8ARgAAAr4CFgQmAlkAAAAHASUB9wAAAAIAMgAAAk8CFgAPABgAAHMRFyM1MxUzMhYWFRQGBiMnMzI2NTQmIyOiPa3wWEdfLy9fR1hVLykpL1UB7zxjvCxNNDNPK2QlJCQlAAACADL//AN5AhYAGAAhAABhESMDBgYjIzUzMjY3EyEVMzIWFhUUBgYjJzMyNjU0JiMjAbSsIgc0QzYYFBQDKgGVdEddLS1dR3RtMCgoMG0Bsv7KQEBmEx4Bg7wrTjQ0TitkJSQjJgAEAEYAAANZAhYAAwAHABQAHQAAcxEzESc1IRUHETMVMzIWFhUUBgYjJzMyNjU0JiMjRoBSAWpKgHRHXS0tXUd0bTAoKDBtAhb96uhkZOgCFrwrTjQ0TitkJSQjJgD//wAn//QCAgIiBAYBYgAAAAIAJ//0AicCIgADACEAAGUhNSEDIiYmNTQ2NjMyFhYXByYmIyIGFRQWMzI2NxcOAgFt/v0BAz9QdkFBdlBEakMIhAg/Lj5ERD4vPweECEJq3lr+vEV+VFR9Ri5WOwcsMl1SU1w0MAY6WjIAAAIAJ//0AicCIgADACEAAHc1IRUHIiYmJzcWFjMyNjU0JiMiBgcnPgIzMhYWFRQGBuIBAsNFa0IIhAg/Lz5ERD4vPwiECENrRE92QUF23lpa6jJaOgYwNFxTUl0yLAc7Vi5GfVRUfkX//wBEAAAAyQLPBCYBJQAAAAYDlB0A//8ADgAAAP8CzwQmASUAAAAGA7bmAP////3/agDwAs8EJgEyAAAABgOURAD//wAGAAACEwLGBCYBIQAAAAcDp/+aAR4ABABG//QDHAIiAAMABwAXACMAAHMRMxEnNTMVFyImJjU0NjYzMhYWFRQGBicyNjU0JiMiBhUUFkaAO8bFT3dBQXdPT3VCQnVPPUREPT5FRQIW/erZZGTlRX5UVX1FRX1VVH5FaFxTUl1dUlNcAAADAEYAAAIZAhYACgAOABcAAGE1IyImNTQ2MzMRITcXBxMzNSMiBhUUFgGZc25ubm7z/i2Scn5ccXEtLS2tYVVVXv3q5xjPARGhKiYnKgACAAb/agITAsYAHAAgAABzETMVNjYzMhYWFREUBiMjNTMyNjURNCYjIgYVEQM1IRVGgBZQMjtRKUtZMRodHiwvND7AAUwCxvgrKTNcPP6tUkhjGSIBMEFBREH+ywJCUVEAAAMAFAAAAigCkQAKABMAFwAAcxEzETMyFhUUBiMnMzI2NTQmIyMnNSEVaIBrbGlpbGtlLSoqLWXUAXECkf65W0pKW2MhISEhzGNjAAAFAC4AAAK9AhYAEwAXABsAHwAjAABzNzY2MyEyFhcXIycmJiMjIgYHBzMRMxEnJzMXIzczByU1IRUuWxAyJgEJJjIQW4JDChkWlBUZCkOJeX/kheB84IXk/pYCTtYoKioo1qgZEhIZqAEe/uL0wsLCwsJgYAAAAwAn//QCNAIiABcAJwAzAAB3JzY2MzIeAjMyNjcXBgYjIi4CIyIGFyImJjU0NjYzMhYWFRQGBicyNjU0JiMiBhUUFnMHFTMaHDIuMBkWJQ8JEicXGC0vMx8ZMKdPd0FBd09PdkFBdk8+Q0M+PkRExGUTFxEVEREQYQ8TERURGuNFflRVfUVFfVVUfkVoXFNSXV1SU1wAAQAVAAACNAIWAA8AAHMDMxMTPgIzMxUjIgYHA9jDh4hoDSEuICwMDxIHkAIW/msBNSYqEGQRFP5zAAQALv+WA6cCFgAFAAkADwAVAABFNSM1MxUlETMRMwMTMwMTISMTAzMTAycvr/3zgNbl3ZXn7/0+le/nld1qamTOagIW/eoBCQEN/vP+9wEJAQ3+8wAAAwBG/5YCYQIWAAUACwAPAABFNSM1MxUnAxMzAxMhETMRAeEvr7jv55nx+f4EgWpqZM5qAQkBDf70/vYCFv3qAAQARv+WAmQCFgAFAAkADQARAABFNSM1MxUlETMRMxEzESU1IRUB5C+v/eKAzoD+bgFjampkzmoCFv3qAhb96uhkZAAAAgAV/2oCOQIWAAYACgAAcwMzExMzAwc1MxXn0oWNjYXSgIACFv6AAYD96pbb2wAAAwAV/2oCOQIWAAMACgAOAABzNSEVIQMzExMzAwc1MxU3AeD+0NKFjY2F0oCAZGQCFv6AAYD96pbb2wAAAgAu/5YCdQIWAAUAEQAARTUjNTMVJRMDMxc3MwMTIycHAfUwsP25wLmLeniNuL+Lf4BqamTOagEQAQa2tv75/vHAwAACAEb/lgJ2AhYABQAdAABFNSM1MxUnERcOAiMiJiY1NTMVFBYzMjY2NzUzEQH2MLDRKxM5Si8/WC6AMy0cMicKgGpqZM5qAQgrEh8SJE9ByLg0JwwUC+j96v//AEYAAAITAsYEBgEhAAD//wBQAAAA0ALGBAYBvwAAAAIAJ//0AicCIgAXAB4AAEEyFhYVFAYGIyImJjU1ISYmIyIGByc2NhMjFhYzMjYBIlB1QEB0T0xxQAF8A0Y6KjgMgxaB3fcEQjI1QgIiRX5UVH5FRIBaHUdGJiQITlr+t0E/Qv//AEYAAAIOAsYEJgJDAAAABgOecgAAAwAn//QCNAIiAAMAEwAfAAB3NSEVByImJjU0NjYzMhYWFRQGBicyNjU0JiMiBhUUFmwBg8FPd0FBd09PdkFBdk8+Q0M+PkRE2mJi5kV+VFV9RUV9VVR+RWhcU1JdXVJTXP//ABX/agIlAsYEJgGIAAAABgOeZQD//wAi//QCAQIiBAYBlwAA//8AJ//0AicCIgQGAasAAP//ACf/9AInAtQEJgEGAAAABgO3Yv7//wBFAAAAyQLWBCYBJQAAAAYDuB0A//8AEwAAAPoC1gQmASUAAAAGA7rsAP////3/agDwAtYEJgEyAAAABgO4RAAAAQATAAACrALGAAYAAHMBMwEjAwMTAQCZAQCFx8gCxv06AkP9vQABACsAAALIAtYAKAAAczUXLgI1ND4CMzIWFhUUBgYHNxUhNT4CNTQmJiMiBgYVFBYWFxUtjitBJC9XfExollEjQCyO/t8sSCkwWkA/WTApRyxxARdPaj9LfV0yWJplP2pPFwFxcQJEcEVNcDw8cE1FcEQCcQAAAgATAAACVQLGABcAGwAAYSIuAicDJiYjIzUzMhYWFxMeAjMzFSETFwMCFiAuIx8OpA0aHTVPLDksE6MJDxYSJP2+22vBECI1JQGZHx9jHj4w/mcUHA5jAgcz/iwAAAIARv9qAg4CFgADABgAAFcRFxU3IiY1ETMRFBYzMjY1ETMRIycXBgZGgS9RX4AtLjQ5gHUDEAxalgF8rNCKa18BWP7IQz9FQgEz/eqTBUxOAAADAC0AAAJ7AhYACwAPABMAAGEiJjURMxEUFjMzFSERMxEDNSEVAlNYU3AhHyL+G3DYAk5XUAFK/rYgJGMB7/4RAbJkZAAAAgAu//ACfQLWAA8AHQAARSImJjU0NjYzMhYWFRQGBicyNjU0JiYjIgYGFRQWAVVahUhIhVpchEhIhFxOVCZHNTNIJlQQWqZycqdbW6ZzcqZacYN+VHQ7O3RUfoMAAAEAJgAAAUACxgAKAABzESM1MzI2NjUzEb6YPSs0F2cB52MWNy/9OgABADsAAAJIAtYAIAAAczQ2Njc+AjU0JiYjIgYHJzY2MzIWFhUUBgYHBgYHIRU7MHJhMDoaGjMmPUcIhgqPeU5wOyVTRlhYAwFxVoFrMxooKx4eLRpFQAhvfzVgPzZOQSUvVyFxAAABAC7/8AJPAtYALAAARSImJzcWFjMyNjY1NCYjIzUzMjY1NCYjIgYHJzY2MzIWFhUUBgc1FhYVFAYGATx/igWFBkk6J0AmTkE+PjNFOTw7PAaFC4VyUHA7VE5XYkR8EHVjBjk0FzAmOjhnKzMuMjAnB1hpMFg9QFIOEQxjTERgMwAAAgAaAAACVQLGAAoADQAAYTUhNQEzETMVIxUlMxEBfv6cAU+XVVX+qNaOagHO/jlxjv8BHgAAAQA5//ACVgLGACQAAEUiJiYnNxYWMzI2NTQmJiMiBgcjEyEVIQcnPgIzMhYWFRQGBgFGU3RABoUISDhBSSE+LC1DD4QxAbP+vhwREDRFKEhrO0N7EDRdPgcyMkdBKT4iJyABmnHiDxwnFD5sRUtxPgAAAgAu//ACQwLWAB8ALgAARSImJjU0PgIzMhYXByYmIyIGByc+AjMyFhYVFAYGJzI2NTQmJiMiBgYVFBYWATpXeD0iRnBOZHQUfAwyM0xXBBQLM0wzR2w7Q3dPPEshOScpPyUhPRBMkmZZmHFAYlIKJSmCiAQfNiE6a0dOcTttS0IpPiEhPikqPyQAAQAUAAACGgLGAAwAAHM0NjY3ITUhFQ4CFak5aUj+gQIGUGozbtLBVHFqWrfPfAAAAwAk//ACYALWAB0AKQA1AABFIiYmNTQ2NxcmJjU0NjYzMhYWFRQGBzcWFhUUBgYnMjY1NCYjIgYVFBYTMjY1NCYjIgYVFBYBQlaBR2FRAkJQPHFPT3E8T0MCUWFHgFdFU01LSk5TRTg+PDo5PT4QMF1FTmcQFQ9RQTlYMjJYOUFQEBUQZ05FXTByOTg1QUE1ODkBSC8vKzIyKy8vAAACACT/8AI8AtYAHgAuAABFIiYnNxYWMzI2NRcGBiMiJiY1NDY2MzIWFhUUDgIDMjY2NTQmJiMiBgYVFBYWARxfdhiACzcrUE8UGmBFRWs8QnVNXns7IUVtQSo9IyE8Kig7ICA6EFlPCB8heYkGOzw9bElPcj5RmGxblGk5AVshPywsQSUkQSwrQCIAAAQAJ//0AwkC1gALABMAHAAwAABlMjY1NCYjIgYVFBY3Iic3FhUUBicmJjU0NjMyFwMiLgI1ND4CMzIeAhUUDgIBmk5aWk5NWlpNFhFwBydwBAUoKBgQKkyGZjk5ZoZMTYVmOTlmhZhsXl9qal9ebEcOuBwnQUJBDiETQkAL/hs5ZoZNTIVmOTlmhUxNhmY5AAIAJ//0AwkC1gAJAB0AAGUzESMUBiMjFTMTIi4CNTQ+AjMyHgIVFA4CAYNYRi8tGmQVTIZmOTlmhkxNhWY5OWaFoAGEKi9C/ms5ZoZNTIVmOTlmhUxNhmY5AAIAJ//0AwkC1gAfADMAAGUhNSM0Njc3NjY1NCYjIgYHFzY2MzIWFRQGBgcHDgIXIi4CNTQ+AjMyHgIVFA4CAREBGbsWHCwsMERDQUsGUAUgHRkcCBQRMSwsEIdMhmY5OWaGTE2FZjk5ZoWgSw4dDxYWNy8zQUM9BCEdGhYPFRAKGRYyRN45ZoZNTIVmOTlmhUxNhmY5AAIAJ//0AwkC1gApAD0AAGUyNjU0Jic2NjU0JiMiBgcXNjYzMhYVFAYjIxUzMhYVFAYjIiYnBx4CFyIuAjU0PgIzMh4CFRQOAgGdSlAoMSMlRElERwZXAh0bHRkdGR0dJCIiICEgAlYDHUA0TIZmOTlmhkxNhWY5OWaFmEE1IzIKCSkkLjo7MwUUGBoVFhdBHRgZGxkVAyQzGqQ5ZoZNTIVmOTlmhUxNhmY5AAADACf/9AMJAtYACgANACEAAGUzNTM1IzUjBxUzJzcVAyIuAjU0PgIzMh4CFRQOAgGgWDMzXbC1YGAITIZmOTlmhkxNhWY5OWaFoFFH6/JAR319/rw5ZoZNTIVmOTlmhUxNhmY5AAACACf/9AMJAtYAHgAyAABlMjY1NCYjIgYHNzM1IwczNjYzMhYVFAYjIiYnBxYWFyIuAjU0PgIzMh4CFRQOAgGZSU8+QBokCwmm7h5SCh4YHR8hIBofBFcFSURMhmY5OWaGTE2FZjk5ZoWYST85SA0MVEfjEBMmHR4kFBUEMjmkOWaGTUyFZjk5ZoVMTYZmOQADACf/9AMJAtYAGQAmADoAAGUyNjU0JiMiBgc2NjMyFhc3JiYjIgYGFRQWNyImNz4CMzIWFRQGByIuAjU0PgIzMh4CFRQOAgGeRlVNPh8rCwQqJRkfBE8JRDw8SyRUSR8nAQERIBQiJCUqTIZmOTlmhkxNhWY5OWaFmEhBQ0MVDzA0FBIIMDI5Yz9cXEYmIBUdECMgHybqOWaGTUyFZjk5ZoVMTYZmOQACACf/9AMJAtYADAAgAABlMzQ2Njc1IRUzDgIXIi4CNTQ+AjMyHgIVFA4CAVxWGzQm/vKyIzIaPEyGZjk5ZoZMTYVmOTlmhaBDb2IwQEstZm3lOWaGTUyFZjk5ZoVMTYZmOQAABAAn//QDCQLWABcAIwAvAEMAAGUyNjU0Jic2NjU0JiMiBhUUFhcGBhUUFjciJjU0NjMyFhUUBiciJjU0NjMyFhUUBgMiLgI1ND4CMzIeAhUUDgIBnVJLLSkhJENJSEQlICosTFEhJCQhIiMjIhkdHBobGx0eTIZmOTlmhkxNhWY5OWaFmDw0JTYOCigkLzU1LyQoCg42JTQ8RhkbGiIiGhsZrhcYFBYWFBgX/mg5ZoZNTIVmOTlmhUxNhmY5AAMAJ//0AwkC1gAZACYAOgAAQSIGFRQWMzI2NwYGIyImJwcWFjMyNjY1NCYHMhYHFAYGIyImNTQ2EyIuAjU0PgIzMh4CFRQOAgGeRVVMPyArCgMsJBkfBFAKQz08SyRTSiAmARMeFSIkJR1MhmY5OWaGTE2FZjk5ZoUCK0hBQ0MVDzA0FBIIMDI5Yz9cXEYmIBUdECMgHyb+Dzlmhk1MhWY5OWaFTE2GZjn//wAn/+oDHgLgBCYDzQAAAAcC1wDV/13//wAn/+oDHgLgBCYDzQAAAAcC2AER/13//wAn/+oDHgLgBCYDzQAAAAcC2QDt/13//wAn/+oDHgLgBCYDzQAAAAcC2gD3/13//wAn/+oDHgLgBCYDzQAAAAcC2wDo/13//wAn/+oDHgLgBCYDzQAAAAcC3ADn/13//wAn/+oDHgLgBCYDzQAAAAcC3QDh/13//wAn/+oDHgLgBCYDzQAAAAcC3gEK/17//wAn/+oDHgLgBCYDzQAAAAcC3wDp/10ABAAn/+oDHgLgABMAJwBBAE4AAEUiLgI1ND4CMzIeAhUUDgInMj4CNTQuAiMiDgIVFB4CEzIWFRQGBiMiJic3FhYzMjY3BgYjIiY1NDYXIgYVFBYzMjY2NTYmAaJPiWg7O2iJT06KaDw8aIpOPmxSLi5SbD4+bVEuLlFtR0hTJEs8PEQJTwUeGSUrAworID5NVUQiJSQiFR8SASYWO2iKT06JaDs7aIlOT4poO1ItUm0+PmxRLS1RbD4+bVItAe9cXD9jOTIwCBIUNDAPFUNDQUhGJh8gIxAdFSAmAAMALv/wAn0C1gADABMAIQAAdwEzARciJiY1NDY2MzIWFhUUBgYnMjY1NCYmIyIGBhUUFpsBGWL+51hahUhIhVpchEhIhFxOVCZHNTNIJlRaAhP97WpapnJyp1tbpnNyplpxg35UdDs7dFR+gwAAAgALAAABtALGAAMADgAAczUhFSERIzUzMjY2NTMRCwGp/u+YPSs0F2dxcQHnYxY3L/06AAIAJP/wAkwC1gAPABsAAEUiJiY1NDY2MzIWFhUUBgYnMjY1NCYjIgYVFBYBOFd7QkJ8Vld7QkJ6WEhGRkhHR0cQWqZycqdbW6ZzcqZacYN+foWFfn6DAAACAFsAAAIVAsYAAwAOAABzNSEVIREjNTMyNjY1MxFbAbr+5J5DKzQXZ3FxAedjFjcv/Tr//wAyAAACPwLWBAYChvcA//8AKP/wAkkC1gQGAof6AP//ABsAAAJWAsYEBgKIAQD//wAq//ACRwLGBAYCifEA//8ALv/wAkMC1gQGAooAAP//ADUAAAI7AsYEBgKLIQD//wAa//ACVgLWBAYCjPYA//8ALP/wAkQC1gQGAo0IAP//ACj/+AF3AYsEBwLXAAD+vf//ABQAAADQAYQEBwLYAAD+vf//ACkAAAFDAYsEBwLZAAD+vf//ABT/+AFHAYsEBwLaAAD+vf//AAoAAAFKAYMEBwLbAAD+vf//ACj/+AFTAYMEBwLcAAD+vf//ACj/+AFeAYsEBwLdAAD+vf//ABQAAAEiAYQEBwLeAAD+vv//AB7/+AFYAYsEBwLfAAD+vQACACn/+AFgAYsAGQAmAABTMhYVFAYGIyImJzcWFjMyNjcGBiMiJjU0NhciBhUUFjMyNjY1NibESFQkTDs9QwpQBB4aJCsECisgP01WQyEmJSIUHxIBJgGLXFw/YzkyMAgSFDQwDxVDQ0FIRiYfICMQHRUgJgD//wAoATsBdwLOBAYC1wAA//8AFAFDANACxwQGAtgAAP//ACkBQwFDAs4EBgLZAAD//wAUATsBRwLOBAYC2gAA//8ACgFDAUoCxgQGAtsAAP//ACgBOwFTAsYEBgLcAAD//wAoATsBXgLOBAYC3QAA//8AFAFCASICxgQGAt4AAP//AB4BOwFYAs4EBgLfAAAAAgApATsBYALOABkAJgAAUzIWFRQGBiMiJic3FhYzMjY3BgYjIiY1NDYXIgYVFBYzMjY2NTYmxEhUJEw7PUMKUAQeGiQrBAorID9NVkMhJiUiFB8SASYCzlxcP2M5MjAIEhQ0MA8VQ0NBSEYmHyAjEB0VICYAAAH/OAAAAW4CxgADAABjATMByAHeWP4iAsb9Ov//ABQAAAMVAscEJgLYAAAAJwLCASwAAAAHAtkB0v69//8AFP/4AxkCxwQmAtgAAAAnAsIBLAAAAAcC2gHS/r3//wAp//gDWQLOBCYC2QAAACcCwgFsAAAABwLaAhL+vf//ABQAAALuAscEJgLYAAAAJwLCASwAAAAHAtsBpP69//8AFAAAAycCzgQmAtoAAAAnAsIBZQAAAAcC2wHd/r3//wAU//gDJQLHBCYC2AAAACcCwgEsAAAABwLcAdL+vf//ABT/+AMqAscEJgLYAAAAJwLCASwAAAAHAt8B0v69//8AFP/4A2MCzgQmAtoAAAAnAsIBZQAAAAcC3wIL/r3//wAo//gDbwLGBCYC3AAAACcCwgFxAAAABwLfAhf+vf//ABT/+AMWAsYEJgLeAAAAJwLCARgAAAAHAt8Bvv69//8AKP+UAXcBJwQHAtcAAP5Z//8AFP+cANABIAQHAtgAAP5Z//8AKf+cAUMBJwQHAtkAAP5Z//8AFP+UAUcBJwQHAtoAAP5Z//8ACv+cAUoBHwQHAtsAAP5Z//8AKP+UAVMBHwQHAtwAAP5Z//8AKP+UAV4BJwQHAt0AAP5Z//8AFP+cASIBIAQHAt4AAP5a//8AHv+UAVgBJwQHAt8AAP5ZAAIAKf+UAWABJwAZACYAAFMyFhUUBgYjIiYnNxYWMzI2NwYGIyImNTQ2FyIGFRQWMzI2NjU2JsRIVCRMOz1DClAEHhokKwQKKyA/TVZDISYlIhQfEgEmASdcXD9jOTIwCBIUNDAPFUNDQUhGJh8gIxAdFSAmAAADACgBOwF3As4ACwAXABsAAFMiJjU0NjMyFhUUBicyNjU0JiMiBhUUFgcnNxfQTlpaTk1aWk0oKCknKCgrDiGHIQE7bF5fampfXmxHQkFAQkBCPEcGMuEyAAABABQBQwDQAscACQAAUzUjNTMyNjUzEXllGi4uRgFD6UIvKv58AAEAKQFDAUMCzgAfAABTNDY2Nzc+AjU0JiMiBgcnNjYzMhYVFAYHBwYGFTMVKhAsLDERFAgcGR0gBVAGS0FDRDAsLBwWuwFDMkQyFhkKEBUPFhodIQQ9Q0EzLzcWFg8dDksAAQAUATsBRwLOACkAAFMiJiYnNxYWMzI2NTQmIyM1MzI2NTQmIyIGByc2NjMyFhUUBgcWFhUUBq04QR0DVgIgISAiIiQdHRkeGh0aHgJXBkdESUQkJDEoUAE7GjMkAxUZGxkYHUEXFhUaGBQFMzs6LiQpCQoyIzVBAAACAAoBQwFKAsYACgANAABTNSM1NzMVMxUjFSczNcC2sVwzM7hhAUNRQPLrR1GYfQABACgBOwFTAsYAHgAAUyImJzcWFjMyNjU0JiMiBgcjNzMVIwc2NjMyFhUUBrtFSQVWBR8ZISEfHRkeCVId76YKDCQZQT5PATs5MgQVFCQeHSYTEONHVAwNSDk/SQAAAgAoATsBXgLOABkAJgAAUyImNTQ2NjMyFhcHJiYjIgYHNjYzMhYVFAYnMjY1NCYjIgYGBwYWxEhUJEw7PUMKUAQfGSQrBAsrHz9MVUQiJSQiFB8SAQEnATtcXD9jOTIwCBIUNDAPFUNDQUhGJh8gIxAdFSAmAAEAFAFCASICxgAMAABTNDY2NyM1IRUOAhVXGjIjsgEOJjQbAUI5bWYtS0AwYm9DAAMAHgE7AVgCzgAXACMALwAAUyImNTQ2NyYmNTQ2MzIWFRQGBxYWFRQGJzI2NTQmIyIGFRQWNzI2NTQmIyIGFRQWu1FMLCogJURISUMkISktS1IiIyMiISQkIRkdGxsaHB0BOzw0JTYOCigkLzU1LyQoCg42JTQ8RhkbGiIiGhsZrhcYFBYWFBgXAAIAKQE7AWACzgAZACYAAFMyFhUUBgYjIiYnNxYWMzI2NwYGIyImNTQ2FyIGFRQWMzI2NjU2JsRIVCRMOz1DClAEHhokKwQKKyA/TVZDISYlIhQfEgEmAs5cXD9jOTIwCBIUNDAPFUNDQUhGJh8gIxAdFSAmAAACAD4AKwkiApkAAwAJAABTNSEVBQEBMwEBPgiC/qABN/7KiwE2/skBJ3d3/AE4ATb+yf7JAAACAD4AKwbKApkABQAJAABlAQEzAQElNSEVBQgBN/7KiwE2/sn6qwZFKwE4ATb+yf7J/Hd3AAACAD4AKwRyApkABQAJAABlAQEzAQElNSEVArABN/7KiwE2/sn9AwPtKwE4ATb+yf7J/Hd3AAABACcAAAC5AIwAAwAAczUzFSeSjIwAAQAn/2IAuQCMAAYAAFc3IzUzFQcwND2SQp6ejHyuAP//AFAAAADiAfwEJgLoKQAABwLoACkBcf//AFD/YgDiAfwEJwLoACkBcQAGAukpAP//ACcAAAJnAIwEJgLoAAAAJwLoANcAAAAHAugBrQAAAAIAMAAAAMICxgALAA8AAHcuAjU1MxUUBgYHBzUzFVEECgiCBwoEeJLcImBlKNvbKGVgItyMjAAAAgAw/14AwgIkAAsADwAAVzU0NjY3Mx4CFRUDMxUjOwgKBFcECgeNkpKi2yhlYCIiYGUo2wLGjAACACcAAAIdAtYAHQAhAAB3NDY3PgI1NCYjIgYHJz4CMzIWFhUUBgYHBgYVBzUzFd8sNiUmDTczO0AHhgZBck9LazgZNywmHYqS2U1VHRQfIxoqNj48BkJmOjZdOyw8MRsWNDHZjIwAAAIAJ/9eAh0CNAAdACEAAEUiJiY1NDY2NzY2NTMUBgcOAhUUFjMyNjcXDgITFSM1ARZMajkaNi0mHIAtNSUmDTczOkIFhgZBcQySojZdOyw8MRsWNTBNVR0UHyMaKjY+PAZCZjoC1oyMAP//ACcA6QC5AXUEBwLoAAAA6QABACcArwEyAbMADwAAdyImJjU0NjYzMhYWFRQGBq0oPCIiPCgoPCEhPK8iOyUmOyEhOyYlOyIAAAEAJwFyAYEC0gARAABTJzcjNRcnNxc3Fwc3FSMXByecRTxsbDxFOTlFPmxsPkU5AXIpW1gBWyphYSpbAVhbKV8AAAIAJwEZAWcB4QADAAcAAFM3MwcjNzMHuj1wWuY+b1oBGcjIyMgABP//AAACJgLGAAMABwALAA8AAGETMwMlNyEHBRMzAwM3IQcBD3V0dv59DwHyD/49dHR1fA8B8g8Cxv06r2ZmrwLG/ToBq2dnAAABACL/kgHIAu4AAwAAVwEzASIBKH7+2G4DXPykAAABACD/kgHFAu4AAwAARSMBMwHFff7Yfm4DXAD//wASAOkApAF1BAcC6P/rAOkAAQAn//UAxwCRAAsAAFciJjU0NjMyFhUUBnckLCwkJCwsCywiIiwsIiIsAP//AFD/9QDwAgUEJgL5KQAABwL5ACkBdP//AFD/YgDwAgUEJgLpMAAABwL5ACkBdP//ACf/9QJvAJEEJgL5AAAAJwL5ANQAAAAHAvkBqAAAAAIAJ//1AMcCxgALABcAAHcuAjU1MxUUBgYHByImNTQ2MzIWFRQGTwQLB4EHCQUuJCwsJCQsLNwiYGUo29soZWAi5ywiIiwsIiIsAAACACf/XgDHAi8ACwAXAABTMx4CFRUjNTQ2NhMyFhUUBiMiJjU0Nk9WBQkHgQcLLCQsLCQkLCwBSCJgZSjb2yhlYAEJLCIiLCwiIiwAAgAn//UCHQLWAB0AKQAAdzQ2Nz4CNTQmIyIGByc+AjMyFhYVFAYGBwYGFQciJjU0NjMyFhUUBt8sNiUmDTczO0AHhgZBck9LazgZNywmHT8kLCwkJCws2U1VHRQfIxoqNj48BkJmOjZdOyw8MRsWNDHkLCIiLCwiIiwAAAIAJ/9eAh0CPwAdACkAAEEUBgcOAhUUFjMyNjcXDgIjIiYmNTQ2Njc2NjU3MhYVFAYjIiY1NDYBZi01JSYNNzM6QgWGBkFxT0xqORo2LSYcPyQsLCQkLCwBW01VHRQfIxoqNj48BkJmOjZdOyw8MRsWNTDkLCIiLCwiIiwA//8AJwDhAMcBfQQHAvkAAADs//8AJwEzALkBvwQHAugAAAEz/////gDhAJ4BfQQHAvn/1wDs//8AIQErAMEBxwQHAvn/+gE2AAEAJwDuAXsBWgADAAB3NSEVJwFU7mxsAAEAJwDuAisBWgADAAB3NSEVJwIE7mxsAAEAJwDuA2cBWgADAAB3NSEVJwNA7mxsAAEAJ/+VAgkAAAADAABXNSEVJwHia2trAAEAJwC/AzQBlAAdAABlIiYmJyYmIyIGByc+AjMyFhceAjMyNjY3FwYGAlMjODclJUcjLFEtPC5LSCgmVDImMCgYHDE2JDs5cr8OGxQUFiwrVSswFRoaFBcIDyUfVTY2AAEAK/+SASUC7gAKAABXJjU0NzMGFRQWF7SJiXF7Pj1u09vb09fXa9dsAAEADf+SAQcC7gAKAABXIzY2NTQnMxYVFH9yPT57cohubNdr19fT29sAAAEAK/+GAYQC9AAjAABFIiY1NTQmJiM1MjY2NTU0NjMzFSYGFRUUBgcVFhYVFRQWNxUBSFpkFSogICoVZFo8Qz1ELy9EPUN6Z1FTKjUYahg1KlNRZ3ACKS9OR1EIBAhSSE0xKgJuAAEADf+GAWYC9AAjAABXIzUWNjU1NDY3NSYmNTU0Jgc1MzIWFRUUFhYzFSIGBhUVFAZJPEQ9Qy8uRD1EPFtkFSofHyoVZHpuAioxTUhSCAQIUUdOLykCcGdRUyo1GGoYNSpTUWcAAAEAUP+SAWoC7gAHAABFIREhFSMRMwFq/uYBGqCgbgNcZv1wAAEADf+SAScC7gAHAABXNTMRIzUhEQ2goAEabmYCkGb8pAABACf/bgFeA1IABwAARScRNxcHERcBIvv5PNnbkuICI99Cwv4nxQAAAQAn/24BXgNSAAcAAFcnNxEnNxcRYzzb2Tz5kkLFAdnCQt/93QABACcA6wFYAzoABQAAdxEhFSMRJwEx1OsCT1r+CwABACf/mQFYAegABQAAQREhNTMRAVj+z9UB6P2xWgH1AAEAJ//BAT8DOQAGAABFIREhBhUUAT/+6AEYgz8DeNbm5AABACf/wQE/AzkABgAAVzY1NCchESeDgwEYP9jk5tb8iAAAAgAnAOkBVgM6AAUACwAAdxEhFSMRJzMRMzUjJwEvj3VKj9npAlGg/k8rAbFKAAIAJ/+dAVYB7gAFAAsAAEERITUzERcjESMVMwFW/tGPdUqP2QHu/a+gAbEr/k9KAAIAJ//BAUcDOQAGAA8AAEUhESEGFRQXJiY1NDY3IxEBR/7gASCDLTAwMDCWPwN41ubkp2PGY2LHYfzqAAIAJ//BAUcDOQAGAA8AAFc2NTQnIREnMxEjFhYVFAYng4MBIMqXlzEvLz/Y5ObW/IgxAxZhx2Jjxv//ACf/YgC5AIwEBgLpAAD//wAn/18BgACJBCcC6QDH//0ABgLpAP0AAgArAa0BhALWAAYADQAAUwczFSM1NyEHMxUjNTe1NDySQgEOND2SQgLWnot8rZ6LfK0A//8AKwGdAYQCxgQnAukAygI6AAcC6QAEAjoAAQArAa0AvQLWAAYAAFMHMxUjNTe1NDySQgLWnot8rf//ACsBnQC9AsYEBwLpAAQCOgACACcATAI4AdwABgANAABlIyc1NzMHBSMnNTczBwFFkoyMkqsBnpKMjJKrTKNKo8jIo0qjyP//ACkATAI6AdwEJwMjAPUAAAAGAyMCAAABACcATAFFAdwABgAAZSMnNTczBwFFkoyMkqtMo0qjyAAAAQAnAEwBRQHcAAYAAHc3JzMXFQcnq6uSjIxMyMijSqMAAAIAKwGzAU0CxgAEAAkAAFMnNTMDMwMzFQdAFW0HVgdtFQGzwVL+7QETUsEAAQArAbMAmALGAAUAAFMnNTMVBzoPbQ8Bs8FSUsH//wAn/44CKgM1BCYDZgAAAAcDZgDWAAAAAgAn/44CKgM1AAUACwAARSMTAzMTASMTAzMTAXx/r69/rv57fq6ufq9yAdQB0/4t/iwB1AHT/i0AAAIAMv/+AegCxwATABcAAHM1MzI2NxM2NhcXFSMiBgcDBgYnAzUhFTI+Gh4DLQhTRHFZGx8DLgdTRhABdGkdGgGaQ0oBAWkdGv5mQ0oBAaFjYwAEAFD/pQJqAyUAEAAZAB0AJgAAcxEzMhYVFAYGBycWFhUUBiMnMzI2NTQmIyMTETMRAzMyNjU0JiMjUOeIjSdGMAFaYouAjY1BR0VDjUhNlWpGR0dGagLGY2IqQSYCAgNYTF5rbjQwMTP+bwOA/IAB9y8uLjEAAgA+ACsEcgKZAAUACQAAZSMBATMBBSE1IQIAi/7JATaL/soDqfwTA+0rATcBN/7KPHcAAAIAPgArBsoCmQAFAAkAAGUjAQEzAQUhNSECAIv+yQE2i/7KBgH5uwZFKwE3ATf+yjx3AAACAD4AKwkiApkAAwAJAABBITUhASMBATMBCSL3fgiC+N6L/skBNov+ygEnd/6NATcBN/7KAAADAD4AKwbKApkABQALAA8AAGUBATMBASEBATMBASU1IRUFCAE3/sqLATb+yfvi/skBNov+ygE3/pMF1CsBOAE2/sn+yQE3ATf+yv7I/Hd3AAUAJ//qAx4C4AAPABsAJwA7AE8AAHc+AjMyFhYXIyYmIyIGBzciJjU0NjMyFhUUBjMiJjU0NjMyFhUUBgMiLgI1ND4CMzIeAhUUDgInMj4CNTQuAiMiDgIVFB4C4gw3UTExUDgLUA49KSk+DhMXHx8WFh8fsBUfHxUWHx9+T4loOztoiU9Oimg8PGiKTj5sUi4uUmw+Pm1RLi5RbdExSCcnSDEqLCwqyB8WFR4dFhYfHxYVHh0WFh/+UTtoik9OiWg7O2iJTk+KaDtSLVJtPj5sUS0tUWw+Pm1SLQAFACf/6gMeAuAADwAbACcAOwBPAABlIiYmJzMWFjMyNjczDgInIiY1NDYzMhYVFAYzIiY1NDYzMhYVFAYDIi4CNTQ+AjMyHgIVFA4CJzI+AjU0LgIjIg4CFRQeAgGnN1w8CEsLTjMzTQxMCD1cmRcfHxYWHx+wFR8fFRYfH35PiWg7O2iJT06KaDw8aIpOPmxSLi5SbD4+bVEuLlFtpTFVNjJAQDI2VTH0HxYVHh0WFh8fFhUeHRYWH/5RO2iKT06JaDs7aIlOT4poO1ItUm0+PmxRLS1RbD4+bVItAAACAAgAAAJQAkgADwASAABzIiY1ETQ2MyEyFhURFAYjJSEDaSo3NyoBhio3Nyr+ZwGr1jcqAYYqNzcq/noqN3wBcwACACv/iwOFAsYARABTAABFBgYjIiYmNTQ+AjMyFhYVFAYGIyImJzcOAiMiJiY1NDY2MzIWFwc3MwcGBhUUFjMyNjU0JiYjIg4CFRQWFjMyNjcnMjY2NTQmJiMiBgYVFBYCmDh0P3qtW0J8qWd3smM0XDw3QQMVCjVFJDpRKzRePjhNChIIZBIBBRkWMTdGi2ZTiWI2R4dgOmcywSg1GhQqISUzHCtHGBZWo3NnqntDWJ9sVHtEOzEEITUfLVQ4RW4/MSkEWsoXMxIUF2FYXH5ANmOKVVuBQxQVnClCJSAxHChBKS88AAMAJP/wApUC1gAhACsAOQAARSImNTQ2NjcuAjU0NjMyFhYVFAYHFzY3FwYGBxcjJwYGJzI2NycGBhUUFhM+AjU0JiMiBhUUFhYBF3V+HEA1FyASaWFBWC1IT4EcAYEDKCBclx4faDcnNQ6RKyY8PB8lESEfISQIFhBjXC1IQSIbMTUfUF8qSjA9WDChKFAMOmwlbSMXHHIQDrQcOSUoMAFaEyAkFB4gIx8QICEAAAEAKwAAAjACxgAPAABhESImJjU0NjYzIREjESMRAQNBYTY6aUUBHXRFATQxWjw+WzL9OgJg/aAAAgA1/78CFQLWADkASAAARSImJic3FhYzMjY2NTQmJy4CNzY2NyYmNTQ2NjMyFhYXByYmIyIGBhUUFhceAhUUBgcWFhUUBgYDMjY1NCYmIyIGBhUUFhYBMUtuPgWCBzw0JCoUPU5GVSYBASoqLCk4Z0dBZD4HgAc8LhsnFzA7TWIvJykqJjhmNysyKTwfGSkYGTlBLlE2ByowDx0SGygPDio9KSc8FBQ4IzJIJypPOAYpLRAcEhwfDg8rQDAnOBEUOysvRiYBQyYfHCMQEh4UEyUXAAADACv/9AMNAtYAEwAnAEgAAEUiLgI1ND4CMzIeAhUUDgInMj4CNTQuAiMiDgIVFB4CNyImJjU0NjYzMhYWFwcmJiMiBgYVFBYWMzI2NjcXDgIBnEyGZjk5ZoZMTYVmOTlmhU05ZU0sLE1lOTllTSwsTWU9OlozM1o6M1AyBGIFLyMeLhkZLh4YJxgDYgQzUgw5ZoZMTYVmOTlmhU1MhmY5WCxNZjo7ZkwsLExmOzpmTSxMNF09PFw0KEcuBSQsHjclJjcfFSYbBS9KKgAEACsApwJZAtYAEwAjADEAOgAAZSIuAjU0PgIzMh4CFRQOAicyNjY1NCYmIyIGBhUUFhYnETMyFhUUBgcXIycjFSczMjY1NCYjIwFCOmVNKytNZTo7ZE0rK01kOz9gODhgPz1iODhiNXE5Qx8eRk48JQEpGR0dGSmnK01mOjplTSsrTWU6OmZNKz47ZDs7Yjs7Yjs7ZDtFASszLB0uCXhubqYTExISAAAEACsApwJZAtYAEwAjAC4ANwAAZSIuAjU0PgIzMh4CFRQOAicyNjY1NCYmIyIGBhUUFhYnETMyFhUUBiMjFSczMjY1NCYjIwFCOmVNKytNZTo7ZE0rK01kOz9gODhgPz1iODhiJnE8QEA8KgEpGR0dGSmnK01mOjplTSsrTWU6OmZNKz47ZDs7Yjs7Yjs7ZDtFASszLCwybqYTExISAAUAUAFnAzgCxgAHAAsADwATABcAAEEDMxMjEzMDIREzEQM1IRUTETMRMxEzEQJEhkp4KHlFgv4jVbwBIy1Q+FABZwFf/sABQP6hAV7+ogETTEz+7QFf/qEBX/6hAAACACcBgAF9AtYADwAbAABTIiYmNTQ2NjMyFhYVFAYGJzI2NTQmIyIGFRQW0i5OLy9OLi9NLy9NLyAtLSAfLi4BgC5NMDBOLS1OMDBNLl4rIiMrLCIhLAAAAQAoAd0AyALGAAMAAFM3MwcoKXc1Ad3p6f//ACgB3QFpAsYEJgM6AAAABwM6AKEAAAABAFD/kgDMAu4AAwAAVxEzEVB8bgNc/KQAAAIAUP+SAMwC7gADAAcAAFMRMxEDETMRUHx8fAGLAWP+nf4HAWP+nQACAFAAAAH6AsYAAwAHAABzETMRATUhFel4/u8BqgLG/ToBsGZmAAMAUAAAAfoCxgADAAcACwAAcxEzESU1IRUBNSEV6Xj+7wGq/lYBqgLG/TqqZmYBBmZmAAAEAFAAAAQ8AsYAAwANABkAJQAAYTUhFSERMwERMxEjARElIiY1NDYzMhYVFAYnMjY1NCYjIgYVFBYC9QEq/DGYATKCnP7SArhTYGBTUmBgUiMlJSMkJSVcXALG/eoCFv06Agf9+apfUFBfYE9QX0s0MC81NS8wNAACACf/9AInAtYAAwAhAABXEzMDJyImJjU0NjYzMhYWFwcmJiMiBhUUFjMyNjcXDgLlP0o/AVB2QUF2UERqQwiECD8uPkREPi8/B4QIQmoMAuL9HlpFfVVUfUYwWkAGMzVdUlNdNzgGP14zAAAGACsATAJLAmsADwAfACMAJwArAC8AAGUiJiY1NDY2MzIWFhUUBgYnMjY2NTQmJiMiBgYVFBYWByc3FwUnNxcDJzcXBSc3FwE7PGM7O2M8PGM7O2M8IjkjIzkiIzkiIjm0OYY5ASiFOIaGOIU5/maGOYaBO2M8PGM7O2M8PGM7XCI5IyM5IiI5IyM5IpE4hjmFhTmGASk5hTiGhjiFAAIANf+mAlsDIAADADQAAEURMxEnIiYmJzceAjMyNjY1NCYmJy4CNTQ2NjMyFhYXBy4CIyIGFRQWFhceAhUUBgYBJ04fVn5HBoEGKEQwKTofGklHVmkuPHBPU3RDB4EEJD4sOD8bRD5dbS9BdVoDevyGTT1tSQctPiEVKB0cKSIQFTJLOT1dMztoQwcmOiAzKRwlGw4VO1E0P10zAAMANf/wAsoC1gAhACUAKQAARSIuAjU0PgIzMhYWFwcmJiMiBgYVFBYWMzI2NxcOAiU1IQclNSEHAbZEcVQuLlRxRERwTQ+HDUszOU4oKE45NkwLiQ1Ncv43AZkL/nIBrgwQN2OHUVGIZDc8a0gHPElDdUtKdUJRQQdLcj/7Tk6YTk4AAAIANf/0Ao4C1gAYADEAAFM1ITY2NTQmIyIGByc2NjMyFhYVFAYHMxUBIiYmNTQ2NyM1IRUhBgYVFBYzMjY3FwYGNQGQDAs5Ni89FIYYhWNPcDsJBjz+zktuPAYEPAJZ/m0GCT0wLkcRjxaTAYFODBoRKTcxLg1aaDNbPhIfCk7+cy9XOxEbCk5OChcOJjErJQhWYwAEAB4AAAK6AsYACgATABcAGwAAcxEzMhYVFAYjIxURMzI2NTQmIyMHNSEVBTUhFW7zfYyMfXFrREdHRGvSApz9ZAKcAsaAeXmB0wE9Q01MQ3lGRnNGRgAAAwAoAAACrALGAAMADwAYAAB3NSEVBREhMhYVFAYGIyMRETMyNjU0JiMjKAGJ/t8BE32MP3dTkYtCR0ZDi2tQUGsCxnhqR2c2/wABcTo5ODkAAAMAUAAAAoYCxgAYABwAIAAAYQE1MzI2NjU0JiYjIzUzMhYWFRQGBiMjAQE1IRUlNSEVAWb+6tkuPR8fPS7Z3k14RkF3UzwBHv5AAjb9ygI2AQJpGjYnJzMaaTNhR0ZlNf78AbhQUL5QUAACAFAAAALyAsYADQAbAABhETMRMzI2NREzERQGIyERITIWFREjETQmIyMRAQ5szB0gb1BF/fMBTkZQbCAczAIj/jgiHAIt/dBFUQLGUUX+cwGKHSH9lQAAAQA1AAACVALWACgAAHM1NjY1NCYnIzUzJiY1NDY2MzIWFhcHJiYjIgYGFRQWFzMVIwYGByEVNjk8AgJyYQ4ROmhDTGc8CZEJNiUeLhkUC6KXAjA3AY1mHlk3CRMJTidCHTpbNDFWNwcqKhstHhk7JE5JYRtzAAP/+QAAAmwCxgADAAcAEAAAdzUhFSU1IRUBEQMzExMzAxFiAd3+IwHd/rL4kqinkviBV1eYV1f+5wEYAa7+0gEu/lL+6AACACgALgIOAhQAAwAHAAB3ETMRJTUhFeZq/tgB5i4B5v4avmtrAAEAKADsAfABVwADAAB3NSEVKAHI7GtrAAIAKABCAegCAQADAAcAAHcBFwEDNwEHKAF0TP6LS0sBdUyNAXRL/owBdEv+jEsAAAMAKAAbAgQCKAALABcAGwAAZSImNTQ2MzIWFRQGAyImNTQ2MzIWFRQGBTUhFQEWIioqIiIqKiIiKioiIioq/vAB3BspISApKSAhKQF5KiAgKiogICqmZmYAAAIAKACCAfwBywADAAcAAFM1IRUFNSEVKAHU/iwB1AFhamrfa2sAAwAoABsB/AIzAAMABwALAAB3EzMDAzUhFQU1IRWRnGaczwHU/iwB1BsCGP3oAUZqat9rawAAAQAyABoB/AIsAAcAAHc1JRUlNQUVMgGP/nEByhpyrCqscsWIAAABACgAGgHyAiwABwAAZSU1JRUFNQUB8v42Acr+cQGPGsWIxXKsKqwAAgAyAAACAQI5AAMACwAAczUhFSU1JRUlNQUVMgHP/jEBj/5xAcpgYH5vexl8bpiLAAACACgAAAH3AjkAAwALAABhITUhNSU1JRUFNQUB9/4xAc/+NgHK/nEBj2AemIuYbnwZewAAAwAoAAAB+gJGAAMABwALAABzNSEVJREzESU1IRUoAdL+4mr+4gHSYGCEAcL+Pq5nZ///ACgAgAHjAhoEJgNYAJIABgNYAG4AAQAoAO4B4wGsABoAAGUiJicuAiMiBhUjNDYzMhYXFhYzMjY1MxQGAVogKxoSFA8JFhdiSj4iLhgWGA8WF2FK7hgdFRMFLixSZBodGxAuLFNjAAEAKABCAdQBRgAFAABlNSE1IREBeP6wAaxCp13+/AAAAQAoAX8BmgKhAAcAAFMTMxMjJzMHKHiCeGRhGGEBfwEi/t7l5QADACgAWAMdAcYAGwAnADQAAHciJiY1NDY2MzIWFzY2MzIWFhUUBgYjIiYnBgYnMjY3JiYHIgYVFBYhNjY1NCYnJgYHHgLYM1AtLVAzQmUkKF1FNU8sKk04QWEpI2YuJ0sYGEooJi4uAZQmLS0mKEoaES0zWC1TNzZSLzs3OTkxUjQzUzE0Pjg6YS0pKS0BMSQoLgEyIyQwAQEtKhsmFAAAAQAJ/2oBogLGABMAAFcjNzMyNjcTNjYzMwcjIgYHAwYGUkkKLhocBD8IUkRKCikcHwM/B1OWaRggAi9DSWocG/3RQ0kAAAIAEwAAAngCxgAFAAgAAHM1EzMTFSUhAxPygvH+CAGMxmwCWv2mbGwB8AAAAQAL/2oCgALGAAsAAFcRIzUhFSMRIxEjEXpvAnVsfKGWAu9tbf0RAu/9EQABABsAAAICAsYACwAAczU3JzUhFSEXByEVG6OjAef+m6WlAWVx8vJxcfLycQAAAwAV/2oCrgLGAAMABwALAABXEzMDIwMzExM1IRXQrXmyrIN5f3oBJ5YDXPykAe7+EgLyamoAAwAn//UB/wLUAAsAHQArAABlNC4CJzceAxUDIiYmNTQ2NjMyHgMVFAYGJzI2NjU0JiYjIgYVFBYBnh5He1wYcZdYJfJHZzg4Y0IsTD4uFz1tSCY2Hhs0JTc9N/lZf1Y3EGYQTnWaXP7qO2xJSWs8ITM4MQ1ZfEFeIUk+JjgeTkRFTQAABQAn//gDCgLOAAsAFwAjAC8AMwAAUyImNTQ2MzIWFRQGJzI2NTQmIyIGFRQWASImNTQ2MzIWFRQGJzI2NTQmIyIGFRQWBQEzAclGXFxGR1tbRyMjIyMiJCQBwkZcXEZHWlpHIyMjIyIkJP43Ad5Y/iIBblhYWFhYWFhYSDUzMzU1MzM1/kJYWFhYWFhYWEg1MzM1NTMzNUACxv06AAAHACf/+ASGAs4ACwAXACMALwA7AEcASwAAUyImNTQ2MzIWFRQGJzI2NTQmIyIGFRQWASImNTQ2MzIWFRQGJzI2NTQmIyIGFRQWBSImNTQ2MzIWFRQGJzI2NTQmIyIGFRQWBQEzAclGXFxGR1tbRyMjIyMiJCQBwkZcXEZHWlpHIyMjIyIkJAGdRlxcRkdbW0cjIyMjIiQk/LwB3lj+IgFuWFhYWFhYWFhINTMzNTUzMzX+QlhYWFhYWFhYSDUzMzU1MzM1SFhYWFhYWFhYSDUzMzU1MzM1QALG/Tr//wBQAGQA4gJgBCYC6ClkAAcC6AApAdUAAQAn/44BVAM1AAUAAFcjEwMzE6V+rq5+r3IB1AHT/i0AAAEAJ/+OAVQDNQAFAABXAxMzAxPWr69+rq5yAdQB0/4t/iwAAAIAKwAAApkCxgAFAAkAAEkCNQkCETMRApn+yP7KATcBN/6LfQEEATf+yosBNv7J/nECf/2BAAIAKwBRAk0CdQAFAAkAAGURITcFEQUBFwEB6v5JYwG3/d4Bw1n+PFoBuWIB/kgTAcRY/jwAAAIAKwAsAvECmgAFAAkAAGUBATMJAiEVIQEvATf+yosBNv7J/nECf/2BLAE4ATb+yf7JAXV9AAIAKwBSAk4CdAAFAAkAAHchERcDIQMBBwEzAbliAf5IEgHEWP48tAG3Yv5JAiL+PFgBxAACACsAAAKZAsYABQAJAABBFQEBNQEDMxEjApn+yf7JATY9fX0Bwov+yQE2i/7KAjv9gQAAAgArAFICTgJ0AAUACQAAZQchAzcRARcBJwJGYv5IAWIBaVj+PFi0YgG3Yv5JAcBY/jxYAAIAKwAsAvECmgAFAAkAAGUjAQEzASUVITUB7Yv+yQE2i/7KAjv9gSwBNwE3/so9fX0AAgArAFECTQJ1AAUACQAAdycRJRchAQcBN45jAbdj/kkBv1j+PFlaYgG4AWL+llgBxFgAAAQAKwAsBAACmgAFAAkADwATAABlAQEzCQIhFSEXIwEBMwElFSE1Aj4BN/7KiwE2/sn+cQJ//YGzi/7JATaL/soCO/2BLAE4ATb+yf7JAXV9+AE3ATf+yj19fQAABAAr/3kCmQNOAAUACQAPABMAAFMBARUJAhEjEQc1AQEVARMjETMrATgBNv7J/skBdX34ATcBN/7KPX19ATv+yQE2i/7KATcBj/2BAn+ziwE3/sqLATb9xQJ+AAACACsArAJdAd4AGwAeAABlIiYmJyYmIyIGByM+AjMyFhcWFjMyNjcXBgY3JzcBcxYxJwgIExgSIQpiCDJFIys9CgUXFhIlE1QeU7/14KwULScoKh8dLkUnOjQhKSIhMTU9OpBoAAADACsAnQJxAiMAAgAGAAoAAGUnNwERMxE3NSEVAXDQz/68VIIBcLOtrv6PAYb+epJjYwAAAwArAJ0CcQIjAAIABgAKAABlExcXIxEzByE1IQEsAc91VVXW/pABcLMBW67DAYb0YwACACsAdQJnAqMAFQAbAABlITUhMjY2NTQmJiMhNSEyFhYVFAYGByMnNzMHAYL+6wEVJTojIzol/tkBJ0FnPT1ncX+op3+o7GIhNyEiNyBjO2M+PmM6d6iopwACACsAdQJnAqMAFQAbAABlIiYmNTQ2NjMhFSEiBgYVFBYWMyEVBzcnMxcHARBAaD09aEABJ/7ZJDsjIzskARbmqaiApqjsOmM+PmM7YyA3IiE3IWJ3qaeoqAACACsAAAJqAnIABQAIAABhESE1IREBJzcCBf6HAd7+m9rZAYpm/hABCLW1AAIAKwAAAmoCcgAFAAgAAHMjESEVIQUTF5FmAd7+iAEAAdgB8GaCAWq1AAIAKwBUAmoCxgAFAAgAAFMRIRUhEQEXB5EBeP4iAWbZ2ALG/nZmAfD++LW1AAACACsAAAJsAsUABQAIAABlESE1IREHJyEBjv6dAcUxrQFaWwIIYv2WW9AAAAIAKwBUAmoCxgAFAAgAAEEzESE1ISUDJwIFZf4iAXn/AAHZAsb+EGaC/pa1AAACABMAAANCAtoABgANAABzESMBASMRJTMRMycHM+7bAZkBltn+6LVjvb9kAUMBl/5p/r1jATe+vgAAAgArABIBogK2AAIABgAAQSU3AxEzEQGi/om8PnwB1AHh/VwCQ/29AAIAKwC+AjUCyAACAAYAAEEBJQEBFwECGv73AST99gGZWP5nAaQBCRv+TgGZWP5nAAIAKwCrAs8CIgACAAYAAGUTFyUhFSEB7QHh/VwCQ/29qwF3vD58AAACACsAAgI1AgwAAgAGAABlARMBAQcBAREBCRv+TgGZWP5nHgEI/twCCv5nWAGZAAACACsAEgGiArYAAgAGAABlBycTMxEjAaK7vH58fPTi4QHD/b0AAAIAKwACAjUCDAACAAYAAGUFEyUXAScBT/7cGwGXWP5mWB0bASTmWP5nWAAAAgArAK0CzwIkAAIABgAAZSc3BRUhNQEN4uEBw/29rbu8fX19AAACACsAvQI1AscAAgAGAABTAwUTBwE3RhsBJOZY/mZYAaMBJBv+aVgBmVgAAAEAKwCbAzECEgAJAABlJzcVITUXBzUhAQzh4gFC4uH+vJu7vH19vLt9AAEAK//dAaMC4wAJAABlByczESM3FyMRAaO8vH5+vLx+vuHiAULi4f68AAEAK//0Ax0C1gATAABFIi4CNTQ+AjMyHgIVFA4CAaRQiWc5OWeJUFCJZzk5Z4kMN2OGUFGHYzc3Y4dRUIZjNwACACv/9AMdAtYAEwAnAABFIi4CNTQ+AjMyHgIVFA4CJzI+AjU0LgIjIg4CFRQeAgGkUIlnOTlniVBQiWc5OWeJUDpiSioqSmI6OWNKKSlKYww3Y4ZQUYdjNzdjh1FQhmM3ZydHYjk6YkgnJ0hiOjliRycAABAAKwAFAx0C5QAGAA0AFQAdACQALAAzADsAQgBKAFEAWQBgAGgAcAB3AABlJzY2NxcGBSYnNxYWFycmJic3FhYXFyYmJzcWFhclJjU3FBYXATUyNjcXBgYBJzY3FwYGASc2NjcXBgYBJzY3FwYGNyc2NjcXBgYBJzY2NxcGASc2NjMVIgYBNCYnNxYVASYmJzcWFhcXJiYnNxYWFycmJic3FhcCrzoLEQhFFP4QHhw4CxYNlwoTCEwGDgiyEyQRHg4bD/7BCFIDBAEgDxwOEBIk/sxRBg9MBQkBrx8OGgstDyH+akUUGzoKEkouDyERHw4ZAfVLBQgCUQb+WxASJBMOHAFRAwRRCP7xDRwPDhMkEYcGDwhDCxMHjgoXDCseHHI6CxUNLh5TExo8ChIIHw8hECENGAvKBAkHTAQIA88lJAEPHA7+z1IDAlADBAGjDyYhHw0c/mtMBg0IRAoRAeguHhs6ChZERAsRB0sHDf6CHw0cDg8mAYFQAwRSA/7rDxwOESUkAQkFBwNRBAkH5g4YCjEPIBE7ChIIRRMaAAIAKwAAAhMChAAFAAsAAHMTAzMTAyMDEzMDE+2qqn2pqZapqX2qqgFCAUL+vv6+AUIBQv6+/r4AAQAaAAADTQLGAAIAAHMBARoBmQGaAsb9OgABAFD//wMWAsgAAgAAVxEBUALGAQLJ/pwAAAEAGgAAA00CxgACAABTIQEaAzP+ZgLG/ToAAQBQ//8DFgLIAAIAAEUBAQMW/ToCxgEBZQFkAAIAGgAAA00CxgACAAUAAHMBASUhAxoBmQGa/X0B1OsCxv06bAGeAAACAFD//wMWAsgAAgAFAABXEQEFJSVQAsb9mgGP/nEBAsn+nMrKyQAAAgAaAAADTQLGAAIABQAAUyEBAxMTGgMz/mbp6esCxv06Alr+YgGeAAIAUP//AxYCyAACAAUAAEUBAQMRBQMW/ToCxmD+cQEBZQFk/dIBk8kAAAEAJwJTAW8C4AANAABTIiYnMxYWMzI2NzMGBstFVwhkBB8dHh8DZAdWAlNIRSUkJCVFSAACACcCXQFtAs8AAwAHAABTNTMVMzUzFSd9TH0CXXJycnIAAQAnAl0ArALPAAMAAFM1MxUnhQJdcnIAAQAnAlEA5QLeAAMAAFMnMxeBWoE9AlGNjQABACcCUgDlAt4AAwAAUzczByc9gVoCUoyM//8AJwJSAYcC3gQmA5YAAAAHA5YAogAAAAEAMgGyAMICxgADAABTEzMDMh1zNgGyART+7AABACcCUgFjAuQABwAAUzczFyMnMwcnXoBeXU0YTQJSkpJqagABACcCUgFjAuQABwAAUzMXIzczByMnXU0YTV1egALka2uSAAABACcCUwFVAuAADQAAUyImJzMWFjMyNjczBga+QlIDTQUmHyAmBE0DUAJTS0IiHx8iQksAAgAnAj8A7gMEAAsAFwAAUyImNTQ2MzIWFRQGJzI2NTQmIyIGFRQWiyo6OSsqOTkrERYWERAWFgI/OSoqODgqKjk8FhEQFhYQERYAAAEAJwJVAXUC5AAZAABBIiYnJiYjIgYHIzY2MzIWFxYWMzI2NzMGBgEHFSITDRIMDxYDQwE5MBglEg4TChAUAkQCOQJcDQ8LChchQEYODwsJGCJASAAAAQAnAmUBSALGAAMAAFM1IRUnASECZWFhAAABACcCTQDPAvkAEwAAUyM2NjU0JiMiBgc1NjYzMhYVFAahUBMYEBUMGwkJJBg2LR8CTRQkEQ0RBQNGAgUpJyIsAAABACcCUwCxAxoABgAAUzU3MwczFSc8TjUjAlNiZVtsAAEAJwHZAPgCqQAPAABTJzMyNjU0JiczFhYVFAYjLgc1Gh0JBWUGCEhGAdk9GBwYNRIPNBo8NwAAAQAn/2YAmv/NAAMAAFc1MxUnc5pnZwAAAQAn/wcAsf/OAAYAAFc3IzUzFQcnNSN4PPlbbGFmAP//ACf/BwCx/84EBgOjAAAAAQAn/xwBHQAKABcAAFciJic3FhYzMjY1NCYjJzczBxYWFRQGBqQyPg09CRwYGBoaKyQiTx4yLiA35C4jGhQUFBISFyM5KwM0JiEtGAAAAQAn/ykA9QAWABUAAFciJjU0Njc3FwcGBhUUFjMyNjcXBgaSMjkiEiFVIBAPEAsNGQgaDDnXKiceOhoqFioWHwwNDAcGRgoQAAABAGwBJAG4AXUAAwAAUzUhFWwBTAEkUVEAAAEAFAH6AtQCXwADAABTNSEVFALAAfplZQAAAQAoASABQAHwAAMAAFM1JRUoARgBIFh4WAABACj/8AIHAiIAAwAAVwEzASgBiFf+eBACMv3OAAACACcCSwFVA18AAwARAABTNzMHByImJzMWFjMyNjczBgaSNHJLL0JSA00FJh8gJgRNA1AC5nl5m0tCIh8fIkJLAAACACcCSwFVA18AAwARAABTJzMXByImJzMWFjMyNjczBgaSS3I0L0JSA00FJh8gJgRNA1AC5nl5m0tCIh8fIkJLAAACACcCSwFVA20ADQAhAABTIiYnMxYWMzI2NzMGBicjNjY1NCYjIgYHNTY2MzIWFRQGvkJSA00FJh8gJgRNA1AgSBEVDhIMFwgHIBYwKhwCS0tCIh8fIkJLhxMgDwwPBAI+AgQlIx4pAAIAIgJLAVsDfgAZACcAAFMiJicmJiMiBgcjNjYzMhYXFhYzMjY3MwYGByImJzMWFjMyNjczBgb2FCIQDRALDxQCQQE1LBcjEQ0RCg8RAkIBNWZDUQNNBCcfICYDTgNRAwEMDgoJFB86Qg0NCgkUIDpDtktCIh8fIkJLAAACACcCSAHVAz0ABwALAABTNzMXIyczBzc3MwcnXn1eXk4eTqU1d08CSIeHX19ojY0AAAIAJwJIAbcDPQAHAAsAAFM3MxcjJzMHNyczFydefV5eTh5O1k93NQJIh4dfX2iNjQAAAgAnAkgBmwNMAAcAGwAAUzczFyMnMwc3NjY1NCYjIgYHNTY2MzIWFRQGBydefV5eTh5OpBEUDhEOGAgIIRYyKhwPAkiHh19fZBMkDwwOBAJAAwMlJB8rDQAAAgAnAkcBYwNuAAcAIQAAUzczFyMnMwc3IiYnJiYjIgYHIzY2MzIWFxYWMzI2NzMGBidgfGBdUB5QeRQhEQwSCw4UAkEBNS0XIxEMEgkPEQJCATUCR4eHX1+qDA4KCRQfPEANDQoJFCA7QgAAAQBsARoB8AGBAAMAAFM1IRVsAYQBGmdnAAABACgBBgF9AgwAAwAAUzUlFSgBVQEGXqhdAAEAKP/wApEC1gADAABXATMBKAIDZv39EALm/RoAAAIAJwJdARkCzwADAAcAAFM1MxUzNTMVJ2ckZwJdcnJycgACACcCVQFxAtYACwAXAABTIiY1NDYzMhYVFAYzIiY1NDYzMhYVFAZoHSQkHR0kJKsdJCQdHSQkAlUjHh0jIx0eIyMeHSMjHR4jAAEAJwJVAKwC1gALAABTIiY1NDYzMhYVFAZqHiUlHh0lJQJVIx4dIyMdHiMAAQAn/2IApP/RAAsAAFciJjU0NjMyFhUUBmYfICAfHx8fnhscGx0dGxwbAAACACcCVQEOAtYACwAXAABTIiY1NDYzMhYVFAYzIiY1NDYzMhYVFAZcGhsbGhkbG2UaGhoaGhoaAlUgISAgICAhICAhICAgICEg//8AJwJdAW0CzwQGA5MAAP//ACcCXQCsAs8EBgOUAAD//wAnAlEA5QLeBAYDlQAA//8AJwJSAOUC3gQGA5YAAP//ACcCUgGHAt4EJgOWAAAABwOWAKIAAP//ACcCUgFjAuQEBgOZAAD//wAnAlIBYwLkBAYDmgAA//8AJwJTAVUC4AQGA5sAAP//ACcCPwDuAwQEBgOcAAD//wAnAlUBdQLkBAYDnQAA//8AJwJlAUgCxgQGA54AAP//ACf/HAEdAAoEBgOlAAD//wAn/ykA9QAWBAYDpgAA//8AJwJVAXEC1gQGA7cAAP//ACcCVQCsAtYEBgO4AAAAAQA3AcAAvQLGAAMAAFMTMwM3Hmg3AcABBv76//8AKAHdAMgCxgQGAzoAAAABACkBwACVAsYABQAAUyc1MxUHOA9sDgHAtVFRtQACACf/6gMeAuAAEwAnAABFIi4CNTQ+AjMyHgIVFA4CJzI+AjU0LgIjIg4CFRQeAgGiT4loOztoiU9Oimg8PGiKTj5sUi4uUmw+Pm1RLi5RbRY7aIpPToloOztoiU5Pimg7Ui1SbT4+bFEtLVFsPj5tUi0AAAAAAAAwAkYAAwABBAkAAACeAAAAAwABBAkAAQAwAJ4AAwABBAkAAgAOAM4AAwABBAkAAwBEANwAAwABBAkABAAwAJ4AAwABBAkABQAaASAAAwABBAkABgAuAToAAwABBAkACACQAWgAAwABBAkACQBgAfgAAwABBAkACwAwAlgAAwABBAkADAAwAlgAAwABBAkADQEiAogAAwABBAkADgA2A6oAAwABBAkAEAAeA+AAAwABBAkAEQAQA/4AAwABBAkAGQAeA+AAAwABBAkBAAAMBA4AAwABBAkBCQASBBoAAwABBAkBCgAKBCwAAwABBAkBCwAKBDYAAwABBAkBDAAKBEAAAwABBAkBDQAKBEoAAwABBAkBDgAKBFQAAwABBAkBDwAUBF4AAwABBAkBEAAWBHIAAwABBAkBEQAWBIgAAwABBAkBEgA4BJ4AAwABBAkBEwAuBNYAAwABBAkBFAAIBQQAAwABBAkBFQAoBQwAAwABBAkBFgAUBTQAAwABBAkBFwA0BUgAAwABBAkBGAAKBXwAAwABBAkBGQAqBYYAAwABBAkBGgAOAM4AAwABBAkBGwAuBbAAAwABBAkBHAAMBd4AAwABBAkBHQAsBeoAAwABBAkBHgAQA/4AAwABBAkBHwAwBhYAAwABBAkBIAAIBkYAAwABBAkBIQAoBk4AAwABBAkBIgASBnYAAwABBAkBIwAyBogAAwABBAkBJAAKBroAAwABBAkBJQAqBsQAAwABBAkBJgAMBu4AAwABBAkBJwAKBvoAQwBvAHAAeQByAGkAZwBoAHQAIAAyADAAMgA0ACAAVABoAGUAIABHAGUAaQBzAHQAIABQAHIAbwBqAGUAYwB0ACAAQQB1AHQAaABvAHIAcwAgACgAaAB0AHQAcABzADoALwAvAGcAaQB0AGgAdQBiAC4AYwBvAG0ALwB2AGUAcgBjAGUAbAAvAGcAZQBpAHMAdAAtAGYAbwBuAHQAKQBBAHAAbwBzAHQAcgBvAHAAaABlACAAUwBhAG4AcwAgAFMAZQBtAGkAQgBvAGwAZABSAGUAZwB1AGwAYQByADEALgA4ADAAMAA7AFYAUgBDAEwAOwBBAHAAbwBzAHQAcgBvAHAAaABlAFMAYQBuAHMALQBTAGUAbQBpAEIAbwBsAGQAVgBlAHIAcwBpAG8AbgAgADEALgA4ADAAMABBAHAAbwBzAHQAcgBvAHAAaABlAFMAYQBuAHMALQBTAGUAbQBpAEIAbwBsAGQAQgBhAHMAZQBtAGUAbgB0AC4AcwB0AHUAZABpAG8ALAAgAFYAZQByAGMAZQBsACwAIABBAG4AZAByAOkAcwAgAEIAcgBpAGcAYQBuAHQAaQAsACAARwB1AGkAZABvACAARgBlAHIAcgBlAHkAcgBhACwAIABNAGEAdABlAG8AIABaAGEAcgBhAGcAbwB6AGEAQgBhAHMAZQBtAGUAbgB0AC4AcwB0AHUAZABpAG8ALAAgAEEAbgBkAHIA6QBzACAAQgByAGkAZwBhAG4AdABpACwAIABNAGEAdABlAG8AIABaAGEAcgBhAGcAbwB6AGEAaAB0AHQAcABzADoALwAvAGIAYQBzAGUAbQBlAG4AdAAuAHMAdAB1AGQAaQBvAC8AVABoAGkAcwAgAEYAbwBuAHQAIABTAG8AZgB0AHcAYQByAGUAIABpAHMAIABsAGkAYwBlAG4AcwBlAGQAIAB1AG4AZABlAHIAIAB0AGgAZQAgAFMASQBMACAATwBwAGUAbgAgAEYAbwBuAHQAIABMAGkAYwBlAG4AcwBlACwAIABWAGUAcgBzAGkAbwBuACAAMQAuADEALgAgAFQAaABpAHMAIABsAGkAYwBlAG4AcwBlACAAaQBzACAAYQB2AGEAaQBsAGEAYgBsAGUAIAB3AGkAdABoACAAYQAgAEYAQQBRACAAYQB0ADoAIABoAHQAdABwAHMAOgAvAC8AbwBwAGUAbgBmAG8AbgB0AGwAaQBjAGUAbgBzAGUALgBvAHIAZwBoAHQAdABwAHMAOgAvAC8AbwBwAGUAbgBmAG8AbgB0AGwAaQBjAGUAbgBzAGUALgBvAHIAZwBBAHAAbwBzAHQAcgBvAHAAaABlACAAUwBhAG4AcwBTAGUAbQBpAEIAbwBsAGQAVwBlAGkAZwBoAHQATgBvACAAdABhAGkAbAAgAGEAQQBsAHQAIABhAEEAbAB0ACAAbABBAGwAdAAgAFIAQQBsAHQAIABJAEEAbAB0ACAARwBBAGwAdAAgAGEAcgByAG8AdwBzAFIAbwB1AG4AZABlAGQAIABkAG8AdABBAGwAdAAgAG4AdQBtAGIAZQByAHMAQQBsAHQAZQByAG4AYQB0AGkAdgBlACAAZQBuAGMAbABvAHMAaQBuAGcAIABzAGgAYQBwAGUAcwBDAG8AbgB0AGUAeAB0AHUAYQBsACAAYgByAGEAbgBkACAAcwB0AHkAbABlAHMAVABoAGkAbgBBAHAAbwBzAHQAcgBvAHAAaABlACAAUwBhAG4AcwAtAFQAaABpAG4ARQB4AHQAcgBhAEwAaQBnAGgAdABBAHAAbwBzAHQAcgBvAHAAaABlACAAUwBhAG4AcwAtAEUAeAB0AHIAYQBMAGkAZwBoAHQATABpAGcAaAB0AEEAcABvAHMAdAByAG8AcABoAGUAIABTAGEAbgBzAC0ATABpAGcAaAB0AEEAcABvAHMAdAByAG8AcABoAGUAIABTAGEAbgBzAC0AUgBlAGcAdQBsAGEAcgBNAGUAZABpAHUAbQBBAHAAbwBzAHQAcgBvAHAAaABlACAAUwBhAG4AcwAtAE0AZQBkAGkAdQBtAEEAcABvAHMAdAByAG8AcABoAGUAIABTAGEAbgBzAC0AUwBlAG0AaQBCAG8AbABkAEIAbwBsAGQAQQBwAG8AcwB0AHIAbwBwAGgAZQAgAFMAYQBuAHMALQBCAG8AbABkAEUAeAB0AHIAYQBCAG8AbABkAEEAcABvAHMAdAByAG8AcABoAGUAIABTAGEAbgBzAC0ARQB4AHQAcgBhAEIAbwBsAGQAQgBsAGEAYwBrAEEAcABvAHMAdAByAG8AcABoAGUAIABTAGEAbgBzAC0AQgBsAGEAYwBrAEkAdABhAGwAaQBjAFIAbwBtAGEAbgAAAAIAAAAAAAD/nAAyAAAAAAAAAAAAAAAAAAAAAAAAAAADzgAAACQAyQECAQMBBAEFAQYBBwEIAMcBCQEKAQsBDAENAGIBDgCtAQ8BEAERAGMArgCQACUAJgD9AP8AZAESARMAJwEUARUA6QAoAGUBFgDIARcBGAEZARoBGwDKARwBHQDLAR4BHwEgASEBIgApACoA+AEjASQBJQEmAScBKAArASkBKgAsASsAzADNAM4A+gEsAM8BLQEuAS8BMAAtATEBMgAuATMBNAAvATUBNgE3AOIAMAAxATgBOQE6AGYBOwAyANAA0QE8AT0BPgE/AUAAZwFBANMBQgFDAUQBRQFGAUcBSAFJAUoAkQCvALAAMwDtADQANQFLAUwBTQA2AU4A5AD7AU8BUAFRADcBUgFTAVQBVQA4ANQBVgDVAGgBVwDWAVgBWQFaAVsBXAFdAV4BXwFgAWEBYgFjADkAOgFkAWUBZgFnADsAPADrAWgAuwFpAWoBawFsAD0BbQDmAW4BbwFwAXEBcgFzAXQBdQF2AXcBeAF5AXoBewF8AX0BfgF/AYABgQGCAYMBhAGFAYYBhwGIAYkBigGLAYwBjQGOAY8BkAGRAZIBkwGUAZUBlgGXAZgBmQGaAZsBnAGdAZ4BnwGgAaEARABpAaIBowGkAaUBpgGnAagAawGpAaoBqwGsAa0AbAGuAGoBrwGwAbEAbgBtAKAARQBGAP4BAABvAbIBswBHAbQBAQDqAEgAcAG1AHIBtgG3AbgBuQG6AHMBuwG8AHEBvQG+Ab8BwAHBAEkASgD5AcIBwwHEAcUBxgHHAEsByAHJAEwA1wB0AHYAdwHKAcsAdQHMAc0BzgHPAdAATQHRAdIB0wBOAdQB1QBPAdYB1wHYAOMAUABRAdkB2gHbAHgB3ABSAHkAewHdAd4B3wHgAeEAfAHiAHoB4wHkAeUB5gHnAegB6QHqAesAoQB9ALEAUwDuAFQAVQHsAe0B7gBWAe8A5QD8AfAB8QCJAFcB8gHzAfQB9QBYAH4B9gCAAIEB9wB/AfgB+QH6AfsB/AH9Af4B/wIAAgECAgIDAFkAWgIEAgUCBgIHAFsAXADsAggAugIJAgoCCwIMAF0CDQDnAg4CDwIQAhECEgITAhQCFQIWAhcCGAIZAhoCGwIcAh0CHgIfAiACIQIiAiMCJAIlAiYCJwIoAikCKgIrAiwCLQIuAi8CMAIxAjICMwI0AjUCNgI3AjgCOQI6AjsCPAI9Aj4CPwJAAkECQgJDAkQCRQJGAkcCSAJJAkoCSwJMAk0CTgJPAlACUQJSAlMCVAJVAlYCVwJYAlkCWgJbAlwCXQJeAl8CYAJhAmIAwADBAmMAnQCeAmQCZQJmAmcCaAJpAmoCawJsAm0CbgJvAnACcQJyAnMCdAJ1AnYCdwJ4AnkCegJ7AnwCfQJ+An8CgAKBAoICgwKEAoUChgKHAogCiQKKAosCjAKNAo4CjwKQApECkgKTApQClQKWApcCmAKZApoCmwKcAp0CngKfAqACoQKiAqMCpAKlAqYCpwKoAqkCqgKrAqwCrQKuAq8CsAKxArICswK0ArUCtgK3ArgCuQK6ArsCvAK9Ar4CvwLAAsECwgLDAsQCxQLGAscCyALJAsoCywLMAs0CzgLPAtAC0QLSAtMC1ALVAtYC1wLYAtkC2gLbAtwC3QLeAt8C4ALhAuIC4wLkAuUC5gLnAugC6QLqAusC7ALtAu4C7wLwAvEC8gLzAvQC9QL2AvcC+AL5AJsAEwAUABUAFgAXABgAGQAaABsAHAL6AvsC/AL9Av4C/wMAAwEDAgMDAwQDBQMGAwcDCAMJAwoDCwMMAw0DDgMPAxADEQMSAxMDFAMVAxYDFwMYAxkDGgMbAxwDHQMeAx8DIAMhAyIDIwMkAyUDJgMnAygDKQMqAysDLAMtALwA9AMuAy8A9QD2AzADMQMyAzMDNAM1AzYDNwM4AzkDOgM7AzwDPQM+Az8DQANBA0IDQwNEA0UDRgNHA0gAAwNJA0oDSwNMA00DTgARAA8AHQAeAKsABACjACIAogDDAIcADQNPAAYAEgA/A1ADUQNSA1MDVANVA1YDVwNYA1kDWgNbA1wAEACyALMAQgNdAAsADABeAGAAPgBAA14DXwNgA2EDYgNjA2QDZQNmA2cAxADFALQAtQC2ALcAqQCqAL4AvwAFAAoDaANpAKYDagNrA2wDbQNuA28DcANxACMACQCIAIYAiwCKA3IAjACDA3MDdABfAOgAggDCA3UAhAC9AAcDdgN3A3gDeQN6A3sAhQCWAA4A7wDwALgAIACPACEAHwCVAJQAkwCnAGEApABBAJIAnAN8AJoAmQClAJgACADGA30DfgN/A4ADgQOCA4MDhAOFA4YDhwOIA4kDigOLA4wDjQOOA48DkAORA5IDkwOUA5UDlgOXA5gDmQOaA5sDnAOdA54DnwOgA6EAuQOiA6MDpAOlA6YDpwOoA6kDqgOrA6wDrQOuA68DsAOxA7IDswO0A7UDtgO3A7gDuQO6A7sDvAO9A74DvwPAA8EDwgPDA8QDxQPGA8cDyAPJA8oDywPMA80DzgPPA9AD0QPSAI4A3ABDAI0A3wDYAOEA2wDdANkA2gDeAOAD0wPUA9UD1gPXA9gGQWJyZXZlB3VuaTFFQUUHdW5pMUVCNgd1bmkxRUIwB3VuaTFFQjIHdW5pMUVCNAd1bmkwMUNEB3VuaTFFQTQHdW5pMUVBQwd1bmkxRUE2B3VuaTFFQTgHdW5pMUVBQQd1bmkxRUEwB3VuaTFFQTIHQW1hY3JvbgdBb2dvbmVrC0NjaXJjdW1mbGV4CkNkb3RhY2NlbnQGRGNhcm9uBkRjcm9hdAZFY2Fyb24HdW5pMUVCRQd1bmkxRUM2B3VuaTFFQzAHdW5pMUVDMgd1bmkxRUM0CkVkb3RhY2NlbnQHdW5pMUVCOAd1bmkxRUJBB0VtYWNyb24HRW9nb25lawd1bmkxRUJDB3VuaTAxOEYGR2Nhcm9uC0djaXJjdW1mbGV4B3VuaTAxMjIKR2RvdGFjY2VudAd1bmkxRTIwB3VuaTAxRTQESGJhcgtIY2lyY3VtZmxleAJJSgd1bmkxRUNBB3VuaTFFQzgHSW1hY3JvbgdJb2dvbmVrBkl0aWxkZQt1bmkwMDRBMDMwMQtKY2lyY3VtZmxleAd1bmkwMUU4B3VuaTAxMzYGTGFjdXRlBkxjYXJvbgd1bmkwMTNCBk5hY3V0ZQZOY2Fyb24HdW5pMDE0NQNFbmcHdW5pMUVEMAd1bmkxRUQ4B3VuaTFFRDIHdW5pMUVENAd1bmkxRUQ2B3VuaTFFQ0MHdW5pMUVDRQVPaG9ybgd1bmkxRURBB3VuaTFFRTIHdW5pMUVEQwd1bmkxRURFB3VuaTFFRTANT2h1bmdhcnVtbGF1dAdPbWFjcm9uBlJhY3V0ZQZSY2Fyb24HdW5pMDE1NgZTYWN1dGULU2NpcmN1bWZsZXgHdW5pMDIxOAd1bmkxRTlFBFRiYXIGVGNhcm9uB3VuaTAxNjIHdW5pMDIxQQZVYnJldmUHdW5pMUVFNAd1bmkxRUU2BVVob3JuB3VuaTFFRTgHdW5pMUVGMAd1bmkxRUVBB3VuaTFFRUMHdW5pMUVFRQ1VaHVuZ2FydW1sYXV0B1VtYWNyb24HVW9nb25lawVVcmluZwZVdGlsZGUGV2FjdXRlC1djaXJjdW1mbGV4CVdkaWVyZXNpcwZXZ3JhdmULWWNpcmN1bWZsZXgHdW5pMUVGNAZZZ3JhdmUHdW5pMUVGNgd1bmkxRUY4BlphY3V0ZQpaZG90YWNjZW50B3VuaUE3OEIPdW5pMDEzQi5sb2NsTUFID3VuaTAxNDUubG9jbE1BSAZSLnNzMDQLUmFjdXRlLnNzMDQLUmNhcm9uLnNzMDQMdW5pMDE1Ni5zczA0Bkkuc3MwNQtJYWN1dGUuc3MwNRBJY2lyY3VtZmxleC5zczA1DklkaWVyZXNpcy5zczA1D0lkb3RhY2NlbnQuc3MwNQx1bmkxRUNBLnNzMDULSWdyYXZlLnNzMDUMSW1hY3Jvbi5zczA1DElvZ29uZWsuc3MwNQtJdGlsZGUuc3MwNQZHLnNzMDYLR2JyZXZlLnNzMDYQR2NpcmN1bWZsZXguc3MwNgx1bmkwMTIyLnNzMDYPR2RvdGFjY2VudC5zczA2DHVuaTFFMjAuc3MwNgx1bmkxRUI2LnNzMDgOQWRpZXJlc2lzLnNzMDgMdW5pMUVBMC5zczA4D0Nkb3RhY2NlbnQuc3MwOAx1bmkxRUM2LnNzMDgORWRpZXJlc2lzLnNzMDgPRWRvdGFjY2VudC5zczA4DHVuaTFFQjguc3MwOA9HZG90YWNjZW50LnNzMDgOSWRpZXJlc2lzLnNzMDgPSWRvdGFjY2VudC5zczA4DHVuaTFFQ0Euc3MwOAx1bmkxRUQ4LnNzMDgOT2RpZXJlc2lzLnNzMDgMdW5pMUVFMi5zczA4DlVkaWVyZXNpcy5zczA4DHVuaTFFRTQuc3MwOAx1bmkxRUYwLnNzMDgOV2RpZXJlc2lzLnNzMDgOWWRpZXJlc2lzLnNzMDgMdW5pMUVGNC5zczA4D1pkb3RhY2NlbnQuc3MwOBNJZGllcmVzaXMuc3MwNS5zczA4FElkb3RhY2NlbnQuc3MwNS5zczA4EXVuaTFFQ0Euc3MwNS5zczA4FEdkb3RhY2NlbnQuc3MwNi5zczA4CEFfSS5kbGlnCFVfSS5kbGlnBmFicmV2ZQd1bmkxRUFGB3VuaTFFQjcHdW5pMUVCMQd1bmkxRUIzB3VuaTFFQjUHdW5pMDFDRQd1bmkxRUE1B3VuaTFFQUQHdW5pMUVBNwd1bmkxRUE5B3VuaTFFQUIHdW5pMUVBMQd1bmkxRUEzB2FtYWNyb24HYW9nb25lawtjY2lyY3VtZmxleApjZG90YWNjZW50BmRjYXJvbgZlY2Fyb24HdW5pMUVCRgd1bmkxRUM3B3VuaTFFQzEHdW5pMUVDMwd1bmkxRUM1CmVkb3RhY2NlbnQHdW5pMUVCOQd1bmkxRUJCB2VtYWNyb24HZW9nb25lawd1bmkxRUJEB3VuaTAyNTkGZ2Nhcm9uC2djaXJjdW1mbGV4B3VuaTAxMjMKZ2RvdGFjY2VudAd1bmkxRTIxB3VuaTAxRTUEaGJhcgtoY2lyY3VtZmxleAlpLmxvY2xUUksHdW5pMUVDQgd1bmkxRUM5B2ltYWNyb24HaW9nb25lawZpdGlsZGUCaWoHdW5pMDIzNwt1bmkwMDZBMDMwMQtqY2lyY3VtZmxleAd1bmkwMUU5B3VuaTAxMzcGbGFjdXRlBmxjYXJvbgd1bmkwMTNDBm5hY3V0ZQZuY2Fyb24HdW5pMDE0NgNlbmcHdW5pMUVEMQd1bmkxRUQ5B3VuaTFFRDMHdW5pMUVENQd1bmkxRUQ3B3VuaTFFQ0QHdW5pMUVDRgVvaG9ybgd1bmkxRURCB3VuaTFFRTMHdW5pMUVERAd1bmkxRURGB3VuaTFFRTENb2h1bmdhcnVtbGF1dAdvbWFjcm9uBnJhY3V0ZQZyY2Fyb24HdW5pMDE1NwZzYWN1dGULc2NpcmN1bWZsZXgHdW5pMDIxOQR0YmFyBnRjYXJvbgd1bmkwMTYzB3VuaTAyMUIGdWJyZXZlB3VuaTFFRTUHdW5pMUVFNwV1aG9ybgd1bmkxRUU5B3VuaTFFRjEHdW5pMUVFQgd1bmkxRUVEB3VuaTFFRUYNdWh1bmdhcnVtbGF1dAd1bWFjcm9uB3VvZ29uZWsFdXJpbmcGdXRpbGRlBndhY3V0ZQt3Y2lyY3VtZmxleAl3ZGllcmVzaXMGd2dyYXZlC3ljaXJjdW1mbGV4B3VuaTFFRjUGeWdyYXZlB3VuaTFFRjcHdW5pMUVGOQZ6YWN1dGUKemRvdGFjY2VudAd1bmlBNzhDD3VuaTAxM0MubG9jbE1BSA91bmkwMTQ2LmxvY2xNQUgGYS5zczAxC2FhY3V0ZS5zczAxC2FicmV2ZS5zczAxDHVuaTFFQUYuc3MwMQx1bmkxRUI3LnNzMDEMdW5pMUVCMS5zczAxDHVuaTFFQjUuc3MwMQx1bmkwMUNFLnNzMDEQYWNpcmN1bWZsZXguc3MwMQx1bmkxRUE1LnNzMDEMdW5pMUVBRC5zczAxDHVuaTFFQTcuc3MwMQx1bmkxRUFCLnNzMDEOYWRpZXJlc2lzLnNzMDEMdW5pMUVBMS5zczAxC2FncmF2ZS5zczAxDGFtYWNyb24uc3MwMQxhb2dvbmVrLnNzMDEKYXJpbmcuc3MwMQthdGlsZGUuc3MwMQZhLnNzMDILYWFjdXRlLnNzMDILYWJyZXZlLnNzMDIMdW5pMUVBRi5zczAyDHVuaTFFQjcuc3MwMgx1bmkxRUIxLnNzMDIMdW5pMUVCNS5zczAyDHVuaTAxQ0Uuc3MwMhBhY2lyY3VtZmxleC5zczAyDHVuaTFFQTUuc3MwMgx1bmkxRUFELnNzMDIMdW5pMUVBNy5zczAyDHVuaTFFQUIuc3MwMg5hZGllcmVzaXMuc3MwMgx1bmkxRUExLnNzMDILYWdyYXZlLnNzMDIMYW1hY3Jvbi5zczAyDGFvZ29uZWsuc3MwMgphcmluZy5zczAyC2F0aWxkZS5zczAyBmwuc3MwMwtsYWN1dGUuc3MwMwtsY2Fyb24uc3MwMwx1bmkwMTNDLnNzMDMLbHNsYXNoLnNzMDMMdW5pMUVCNy5zczA4DHVuaTFFQUQuc3MwOA5hZGllcmVzaXMuc3MwOAx1bmkxRUExLnNzMDgPY2RvdGFjY2VudC5zczA4DHVuaTFFQzcuc3MwOA5lZGllcmVzaXMuc3MwOA9lZG90YWNjZW50LnNzMDgMdW5pMUVCOS5zczA4D2dkb3RhY2NlbnQuc3MwOAZpLnNzMDgOaWRpZXJlc2lzLnNzMDgOaS5sb2NsVFJLLnNzMDgMdW5pMUVDQi5zczA4DGlvZ29uZWsuc3MwOAdpai5zczA4Bmouc3MwOAx1bmkxRUQ5LnNzMDgOb2RpZXJlc2lzLnNzMDgMdW5pMUVFMy5zczA4DnVkaWVyZXNpcy5zczA4DHVuaTFFRTUuc3MwOAx1bmkxRUYxLnNzMDgOd2RpZXJlc2lzLnNzMDgOeWRpZXJlc2lzLnNzMDgMdW5pMUVGNS5zczA4D3pkb3RhY2NlbnQuc3MwOBF1bmkxRUI3LnNzMDEuc3MwOBF1bmkxRUFELnNzMDEuc3MwOBNhZGllcmVzaXMuc3MwMS5zczA4EXVuaTFFQTEuc3MwMS5zczA4EXVuaTFFQjcuc3MwMi5zczA4EXVuaTFFQUQuc3MwMi5zczA4E2FkaWVyZXNpcy5zczAyLnNzMDgRdW5pMUVBMS5zczAyLnNzMDgIZl9mLmxpZ2EIdF90LmxpZ2EHdW5pMDQxMAd1bmkwNDExB3VuaTA0MTIHdW5pMDQxMwd1bmkwNDAzB3VuaTA0OTAHdW5pMDQ5Mgd1bmkwNDE0B3VuaTA0MTUHdW5pMDQwMAd1bmkwNDAxB3VuaTA0MTYHdW5pMDQxNwd1bmkwNDE4B3VuaTA0MTkHdW5pMDQwRAd1bmkwNDFBB3VuaTA0MEMHdW5pMDQxQgd1bmkwNDFDB3VuaTA0MUQHdW5pMDQxRQd1bmkwNDFGB3VuaTA0MjAHdW5pMDQyMQd1bmkwNDIyB3VuaTA0MjMHdW5pMDQwRQd1bmkwNDI0B3VuaTA0MjUHdW5pMDQyNgd1bmkwNDI3B3VuaTA0MjgHdW5pMDQyOQd1bmkwNDBGB3VuaTA0MkMHdW5pMDQyQgd1bmkwNDJBB3VuaTA0MDkHdW5pMDQwQQd1bmkwNDA1B3VuaTA0MDQHdW5pMDQyRAd1bmkwNDA2B3VuaTA0MDcHdW5pMDQwOAd1bmkwNDBCB3VuaTA0MkUHdW5pMDQyRgd1bmkwNDAyB3VuaTA0NjIHdW5pMDQ2QQd1bmkwNDcyB3VuaTA0NzQHdW5pMDQ5Ngd1bmkwNDlBB3VuaTA0QTIHdW5pMDRBRQd1bmkwNEIwB3VuaTA0QjIHdW5pMDRCNgd1bmkwNEJBB3VuaTA0QzAHdW5pMDREOAd1bmkwNEUyB3VuaTA0RTgHdW5pMDRFRQx1bmkwNDA2LnNzMDUMdW5pMDQwNy5zczA1DHVuaTA0QzAuc3MwNQx1bmkwNDAxLnNzMDgMdW5pMDQwNy5zczA4EXVuaTA0MDcuc3MwNS5zczA4B3VuaTA0MzAHdW5pMDQzMQd1bmkwNDMyB3VuaTA0MzMHdW5pMDQ1Mwd1bmkwNDkxB3VuaTA0OTMHdW5pMDQzNAd1bmkwNDM1B3VuaTA0NTAHdW5pMDQ1MQd1bmkwNDM2B3VuaTA0MzcHdW5pMDQzOAd1bmkwNDM5B3VuaTA0NUQHdW5pMDQzQQd1bmkwNDVDB3VuaTA0M0IHdW5pMDQzQwd1bmkwNDNEB3VuaTA0M0UHdW5pMDQzRgd1bmkwNDQwB3VuaTA0NDEHdW5pMDQ0Mgd1bmkwNDQzB3VuaTA0NUUHdW5pMDQ0NAd1bmkwNDQ1B3VuaTA0NDYHdW5pMDQ0Nwd1bmkwNDQ4B3VuaTA0NDkHdW5pMDQ1Rgd1bmkwNDRDB3VuaTA0NEIHdW5pMDQ0QQd1bmkwNDU5B3VuaTA0NUEHdW5pMDQ1NQd1bmkwNDU0B3VuaTA0NEQHdW5pMDQ1Ngd1bmkwNDU3B3VuaTA0NTgHdW5pMDQ1Qgd1bmkwNDRFB3VuaTA0NEYHdW5pMDQ1Mgd1bmkwNDYzB3VuaTA0NkIHdW5pMDQ3Mwd1bmkwNDc1B3VuaTA0OTcHdW5pMDQ5Qgd1bmkwNEEzB3VuaTA0QUYHdW5pMDRCMQd1bmkwNEIzB3VuaTA0QjcHdW5pMDRCQgd1bmkwNENGB3VuaTA0RDkHdW5pMDRFMwd1bmkwNEU5B3VuaTA0RUYMdW5pMDQzMC5zczAxDHVuaTA0MzAuc3MwMgx1bmkwNDUxLnNzMDgMdW5pMDQ1Ni5zczA4DHVuaTA0NTcuc3MwOAx1bmkwNDU4LnNzMDgGTGFtYmRhB3VuaTAzQTkGbGFtYmRhB3VuaTAzQkMHdW5pMjRGRgd1bmkyNzc2B3VuaTI3NzcHdW5pMjc3OAd1bmkyNzc5B3VuaTI3N0EHdW5pMjc3Qgd1bmkyNzdDB3VuaTI3N0QHdW5pMjc3RQd1bmkyNEVBB3VuaTI0NjAHdW5pMjQ2MQd1bmkyNDYyB3VuaTI0NjMHdW5pMjQ2NAd1bmkyNDY1B3VuaTI0NjYHdW5pMjQ2Nwd1bmkyNDY4CXplcm8uc3MwOQhvbmUuc3MwOQd6ZXJvLnRmBm9uZS50ZgZ0d28udGYIdGhyZWUudGYHZm91ci50ZgdmaXZlLnRmBnNpeC50ZghzZXZlbi50ZghlaWdodC50ZgduaW5lLnRmCXplcm8uZG5vbQhvbmUuZG5vbQh0d28uZG5vbQp0aHJlZS5kbm9tCWZvdXIuZG5vbQlmaXZlLmRub20Ic2l4LmRub20Kc2V2ZW4uZG5vbQplaWdodC5kbm9tCW5pbmUuZG5vbQl6ZXJvLm51bXIIb25lLm51bXIIdHdvLm51bXIKdGhyZWUubnVtcglmb3VyLm51bXIJZml2ZS5udW1yCHNpeC5udW1yCnNldmVuLm51bXIKZWlnaHQubnVtcgluaW5lLm51bXIHdW5pMjE1Mwd1bmkyMTU0B3VuaTIxNTUJb25lZWlnaHRoDHRocmVlZWlnaHRocwtmaXZlZWlnaHRocwxzZXZlbmVpZ2h0aHMHdW5pMjA4MAd1bmkyMDgxB3VuaTIwODIHdW5pMjA4Mwd1bmkyMDg0B3VuaTIwODUHdW5pMjA4Ngd1bmkyMDg3B3VuaTIwODgHdW5pMjA4OQd1bmkyMDcwB3VuaTAwQjkHdW5pMDBCMgd1bmkwMEIzB3VuaTIwNzQHdW5pMjA3NQd1bmkyMDc2B3VuaTIwNzcHdW5pMjA3OAd1bmkyMDc5B3VuaTAwQTAHdW5pMjAyOAd1bmkyMDI5IWh5cGhlbl9oeXBoZW5faHlwaGVuX2dyZWF0ZXIubGlnYRpoeXBoZW5faHlwaGVuX2dyZWF0ZXIubGlnYRNoeXBoZW5fZ3JlYXRlci5saWdhB3VuaTMwMDMWcGVyaW9kY2VudGVyZWQubG9jbENBVAtwZXJpb2Quc3MwOApjb2xvbi5zczA4DnNlbWljb2xvbi5zczA4DWVsbGlwc2lzLnNzMDgLZXhjbGFtLnNzMDgPZXhjbGFtZG93bi5zczA4DXF1ZXN0aW9uLnNzMDgRcXVlc3Rpb25kb3duLnNzMDgTcGVyaW9kY2VudGVyZWQuc3MwOBtwZXJpb2RjZW50ZXJlZC5sb2NsQ0FULmNhc2UbcGVyaW9kY2VudGVyZWQubG9jbENBVC5zczA4IHBlcmlvZGNlbnRlcmVkLmxvY2xDQVQuY2FzZS5zczA4B3VuaTMwMUMNcGFyZW5sZWZ0LmFsdA5wYXJlbnJpZ2h0LmFsdA1icmFjZWxlZnQuYWx0DmJyYWNlcmlnaHQuYWx0D2JyYWNrZXRsZWZ0LmFsdBBicmFja2V0cmlnaHQuYWx0E2JyYWNlbGVmdC5hbHQud2hpdGUUYnJhY2VyaWdodC5hbHQud2hpdGUVYnJhY2tldGxlZnQuYWx0LndoaXRlFmJyYWNrZXRyaWdodC5hbHQud2hpdGURZ3VpbGxlbW90bGVmdC5hbHQSZ3VpbGxlbW90cmlnaHQuYWx0B3VuaTBFM0YQbGVzc19oeXBoZW4ubGlnYRdsZXNzX2h5cGhlbl9oeXBoZW4ubGlnYR5sZXNzX2h5cGhlbl9oeXBoZW5faHlwaGVuLmxpZ2EYbGVzc19oeXBoZW5fZ3JlYXRlci5saWdhB3VuaTI2MzkJc21pbGVmYWNlB3VuaUY4RkYHdW5pMjExNwZtaW51dGUGc2Vjb25kB3VuaTIxMTYERXVybwd1bmkyMEI0B3VuaTIwQjEHdW5pMjBCRAd1bmkyMEI5B3VuaTIwQUEHdW5pMjIwNgd1bmkyMjM2C2dyZWF0ZXIuYWx0CGxlc3MuYWx0B2Fycm93dXAHdW5pMjE5NwphcnJvd3JpZ2h0B3VuaTIxOTgJYXJyb3dkb3duB3VuaTIxOTkJYXJyb3dsZWZ0B3VuaTIxOTYJYXJyb3dib3RoCWFycm93dXBkbgd1bmkyMTlEB3VuaTIxRTQHdW5pMjFFNQd1bmkyMUE5B3VuaTIxQUEHdW5pMjFCMAd1bmkyMUIxB3VuaTIxQjMHdW5pMjFCNA5jYXJyaWFnZXJldHVybgd1bmkyMUU3DGFycm93dXAuc3MwNwx1bmkyMTk3LnNzMDcPYXJyb3dyaWdodC5zczA3DHVuaTIxOTguc3MwNw5hcnJvd2Rvd24uc3MwNwx1bmkyMTk5LnNzMDcOYXJyb3dsZWZ0LnNzMDcMdW5pMjE5Ni5zczA3DmFycm93Ym90aC5zczA3DmFycm93dXBkbi5zczA3B3VuaTI1Q0YGY2lyY2xlB3VuaTI1Q0MHdHJpYWd1cAd1bmkyNUI2B3RyaWFnZG4HdW5pMjVDMAd1bmkyNUIzB3VuaTI1QjcHdW5pMjVCRAd1bmkyNUMxCnVuaTAzMDYuY3kHdW5pMDMwOAd1bmkwMzA3CWdyYXZlY29tYglhY3V0ZWNvbWIHdW5pMDMwQgt1bmkwMzBDLmFsdAd1bmkwMzAyB3VuaTAzMEMHdW5pMDMwNgd1bmkwMzBBCXRpbGRlY29tYgd1bmkwMzA0DWhvb2thYm92ZWNvbWIHdW5pMDMxMgd1bmkwMzFCDGRvdGJlbG93Y29tYgd1bmkwMzI2D3VuaTAzMjYubG9jbE1BSAd1bmkwMzI3B3VuaTAzMjgHdW5pMDMzNQd1bmkwMzM2B3VuaTAzMzcHdW5pMDMzOAt1bmkwMzA2MDMwMQt1bmkwMzA2MDMwMAt1bmkwMzA2MDMwOQt1bmkwMzA2MDMwMwt1bmkwMzAyMDMwMQt1bmkwMzAyMDMwMAt1bmkwMzAyMDMwOQt1bmkwMzAyMDMwMwx1bmkwMzM1LmNhc2UMdW5pMDMzNy5jYXNlDHVuaTAzMzguY2FzZQ51bmkwMzA4Lm5hcnJvdwx1bmkwMzA4LnNzMDgMdW5pMDMwNy5zczA4EWRvdGJlbG93Y29tYi5zczA4E3VuaTAzMDgubmFycm93LnNzMDgNZGllcmVzaXMuc3MwOA5kb3RhY2NlbnQuc3MwOAd1bmkwMkJDB3VuaTAyQjkHdW5pMDJDOBJibGFja0NpcmNsZWRTdHJva2UAAQAB//8ADwABAAIAXgAAAA4AAAEcABAABgBIAEAAOAAwACgAIAABAAYA4QDiAecB6AHpAeoAAQAEAAEBggABAAQAAQFjAAEABAABAU4AAQAEAAEBewABAAQAAQJCAAEABAABAkcAAgAfAAEANQABADcArwABALEA4AABAOEA4gACAOMBBAABAQYBkwABAZUB5gABAecB6gACAe0B7QABAe8B8QABAfMCCAABAgoCDgABAhACGgABAhwCHQABAiECNgABAjgCSAABAkoCUQABAlMCVwABAlkCWwABAl0CZgABAmoCbgABAnECfgABAoACgAABA0ADQQABA0MDQwABA0cDRwABA0sDSwABA4gDiAABA5MDlwADA5kDtQADA7cDuQADAAEAAwAAADwAAAAsAAAAEAACAAQDkwOXAAADmQOgAAUDqwOyAA0DtwO4ABUAAQAGA6IDowOkA6UDpgO5AAIAAgOTA5cAAAOZA6AABQABAAAACgBAAHwABERGTFQAJmN5cmwAGmdyZWsAGmxhdG4AJgAEAAAAAP//AAEAAAAEAAAAAP//AAMAAAABAAIAA2tlcm4ANG1hcmsAHG1rbWsAFAAAAAIADAANAAAACgACAAMABAAFAAYABwAIAAkACgALAAAAAgABAAAADiUGHQAUJBHaDn4ErAKoAhwB3AGGAQoAwACCAB4ABgAQAAEACgACAAEOOgBKAAENfAAMAAkAOAAyADIALAAmACAAIAAaABQAAQDEA24AAQDDA0wAAQDDAz0AAQC+A34AAQC/A20AAQC+A18AAQB6AvkAAgACA58DnwAAA6sDsgABAAYAEAABAAoAAQABHGQAKAABHCwADAAEABYAEAAQAAoAAQBm/2IAAQB1/wcAAQBh/2YAAQAEA6IDowOkA7kABQAAAAEACAABA94ADAABA9IAFgABAAMA4gHpAeoAAwAgABQACAACAAYABgABAu8CFgACAAAABgABAnkCFgACAAYABgABBG8CxgAFAAAAAQAIAAENUAEeAAEMkgAMAAYAXABKADgALAAgAA4AAgAMAAYAAQJDApMAAQDBApMAAgn+AAYAAQIjAqoAAgnyAAYAAQIVAhYAAgAMAAYAAQI4AhYAAQC9AhYAAgAMAAYAAQNiAsYAAQEhAsYAAgpwAAYAAQNrAsYABQAAAAEACAABEEYADAABEEAAFgABAAMA4QDiAegAAwAmABQACAACAAAABgABAlUAAAACAAwABgABA2IACgABASEACgACAAwABgABA2sACgABASQACgAFAAAAAQAIAAESMAAMAAER6AAUAAEAAgHpAeoAAgAYAAYAAgAMAAYAAQJDAQsAAQDBAQsAAgAAAAYAAQIsAYsABQAAAAEACAABGswADAABGpQAHAABAAYA4QDiAecB6AHpAeoABgBcAEoAOAAsACAADgACAAwABgABAkMAAAABAMEAAAACF+QABgABAk4AAAACF9gABgABAhUAAAACAAwABgABAjgAAAABAL0AAAACAAwABgABA2IAAAABASEAAAACGFYABgABA2sAAAAEAAAAAQAIAAEB9gFcAAEB6gAMAIMBSgFKAUoBSgFKAUQBRAFEAUQBRAFEAUQBRAFEAUQBRAFEAUQBRAFEAUQBRAFEAUQBRAFEAUQBPgE+AT4BPgE+AT4BPgE+AT4BPgE+AT4BPgE+AT4BPgE+AT4BPgFKAUQBRAFEAT4BPgE+ATgBOAE4CBQIFAgUCBQIFAEyATIBMgEyATIBMgEyATIBMgEyATIBMgEyATIBMgEyATIBMgEyATIBMgEyATIBLAEsASwBLAEsASYBJgEmASYBJgEmASYBJgEmASYBJgEmASYBJgEmASYBJgEmASYIFAEgASABIAEgASABMgEyATIBJgEmASYBRAEaAUQBRAEyARQBDgEyASABMgEIAAEC2QLGAAECVgIWAAECJAIWAAECfwLGAAEA5gISAAEBlgIWAAEBjgIWAAEBbgIWAAECQQIWAAEB/wLGAAEB3QLGAAEBcAIWAAIAFwBUAFgAAABgAHUABQCKAJwAGwCxALEALgDTANgALwECAQQANQE4ATwAOAFEAVoAPQFpAYAAVAGVAZUAbAG/AcMAbQHVAdoAcgICAgIAeAILAgsAeQIhAiEAegIuAi4AewJLAksAfAJUAlQAfQJlAmUAfgJqAmoAfwJ0AnQAgAJ3AncAgQOIA4gAggABAAAABgABACcCFgABAAEDoQAEAAAAAQAIAAEJrggsAAEI8AAMAlwIGggaCBoIFAgaCBQIDggICBoIGggCCBoIAgf8B/YIGggaCBoH8AgaCBoH6ggaB+QH3gfYB9gH2AfYB9gH2AfSB9IH0gfSB8wHzAfMB8wHxgfMB8YHwAe6B8wHzAfMB8wHtAfMB8wHzAfYB64HrgeuB64HrgeuB64HqAeiB6IHogecB5YHnAecB5wHnAecB5wHkAecB5wHnAeKB4oHigeEB4QHhAecB5wHnAecB5wHfgd4B3gHeAd4B3gHcgdsB2wHbAdmB2wHZgdgB1oHbAdsB2wHVAdsB2wHbAdsB1QHbAdsB2wHbAdsB04HSAdCB6gHPAc8BzwHPAc2BzYHNgc2BzYHNgcwByoHKgcqByoHKgckByQHJAckByQHJAckBx4HJAckByQHJAceByQHJAckByQHJAckCBoHGAcYBxgHGAcYBxIHDAcMBwwHDAcMBwwHBgcMBwAHAAcABwAHnAd4BvoG+gb6BvoG9Ab0BvQG9Ab0BvQG9Ab0BvQG9AbuBu4G7gbuBu4G7ggaCBoIGgfYB8wHzAfMB8wHrgecB5wHnAdsB2wHbAckByQHJAcYBwwHDAcABvQG9Ab0Bu4G6AboBugG4gboBuIG3AbWBugG6AbQBugG0AbKBsQG6AboBugGvgboBugG6AboBrgGsgasBqwGrAasBqwGrAamBqYGpgagBqAGoAagBpoGoAaaBpQGjgagBqAGoAagBogGoAagBqAGggZ8BnYGdgZ2BnYGdgZ2BnYGdgZwBnAGcAZqBmoGagZqBmoGagZqBmoGZAZqBmoGagZeBlgGWAZYBlgGUgZSBlIGUgZSBlIGUgZSBkwGdgZ2BnYGdgZ2BnYGrAasBqwGRgasBkYGQAY6BqwGrAasBjQGLgYuBi4GLgYoBi4GrAasBqwGrAYiBrIGHAYWBhAGEAYQBhAGCgYKBgoGCgYKBgoGBAX+Bf4F/gX+Bf4F+AX4BfgF+AX4BfgF+AXyBewF7AXsBewF5gXsBfgF+AX4BfgF+AXsBl4GXgZeBl4GXgXgBdoF2gXaBdoF2gXaBdQF2gXaBdoF2gXaBlIGdgXOBc4FzgXIBc4FyAXCBc4FzgW8Bc4FvAW2Bc4FzgXOBc4FzgXOBc4FsAWwBbAFqgWwBaoFpAWwBbAFngWwBZ4FmAWwBbAFsAWwBbAFsAWwBZIFkgWSBZIFkgboBugG6AboBqwGoAagBqAGoAZ2BmoGagZqBmoGagZeBlgGrAasBi4F+AX4BewGXgXaBdoF2gXOBc4FzgXOBbAFsAWwBbAIGgWMBYYFhgWABXoFdAV0B8wFbgVoBWIFYgcwByQHJAd+B6IFXAdIB9gFVgdIB0gHEgVQBUoFSgdIBUQFPgeiBzYFOAU4B5wHnAeKBxgFMgdsCBoFbgckB6IHDAcMBxIFUAecB9gFYgdsB0gG9Ab0BvQFdAecBvQG6AUsBSYFJgUmBSAFGgagBqAGoAa4BRQGFgYWBhYGHAYcBqwGsgasBQ4FCAUIBeAFAgT8BPwF+AT2BPAE6gYKBOQE3gZqBmoGWAZwBNgE0gasBewGuAYcBeAFAgZwBZIF+AYWBqwFCAXOBbAGoAZqBmoGWAd4BMwExgTABwwEugABAaQCxgABAY0CxgABAT8CuwABAS4CcAABAVkCFgABAaECFgABASUCFgABAScCFgABAnUCFgABAWkCFgABAn4CFgABAasCFgABATICFgABARwCFgABAR0CFgABARACFgABAWACFgABAT8CFgABAQsCFgABATECFgABAUsCxgABAXACxgABAZUCxgABAvMCxgABAeoCxgABAWECxgABARgCxgABAX4CxgABAW0CxgABAUMCxgABAecCxgABAUYCxgABAZcCxgABAWwCxgABATACxgABAVACxgABAJACxgABASsDbgABASsDPQABASsDfgABASsDXwABASsCFgABARgDbgABARgDPQABARgDfgABARgDXwABARgCFgABAR0C+QABAR4CFgABAToCFgABASMC+QABASQCFgABAScC+QABASgCFgABANcCFgABAT4C0AABARUCFgABANwCFgABASoCFgABATQCFgABAe4CFgABAR8C+QABASACFgABAS0C+QABAS4DbgABAS4DTAABAS4DPQABAb4CFgABAIYCqgABAK0CFgABAaQCFgABAIYC+QABAIYCFgABAIgCsgABAS0CFgABANgCxgABASECFgABAS0C9wABAS4DbAABAS4DSgABAS4DOwABAS4CFAABATYCFgABAS4CFgABATgCFgABAdoCFgABASIC+QABASIDbgABASIDTAABASIDPQABASIDfgABASMDdgABASIDXwABASICFgABAXgCxgABAOQCxgABAVMCxgABASkCxgABATIDqQABATMCxgABAUoCxgABAfACxgABAV0DqQABAV0CxgABASQCxgABAWoCxgABAUQCxgABAVYCxgABAT0CxgABAUwCxgABAioCxgABAX0DqQABAX0EHgABAX0D/AABAX0D7QABAX0CxgABAXYCxgABAX8CxgABAcMCxgABAVQCxgABAegCxgABAJEDqQABAvoCxgABAJECxgABAWcCxgABAXoCxgABAXcCxgABAUADqQABAUAEHgABAUAD/AABAUAD7QABAUACxgABAUUCxgABAXQCxgABAVwCxgABAh4CxgABAV8CxgABAWIDqQABAWMEHgABAWMD/AABAWMD7QABAWMELgABAWQEJgABAWMEDwABAWMCxgACACAAAQA1AAAANwCvADUAsQDgAK4A4wEEAN4BBgGTAQABlQHmAY4B7QHtAeAB7wHxAeEB8wH+AeQCAAICAfACBAIIAfMCCgIKAfgCDAIOAfkCEAISAfwCFAIaAf8CHAIdAgYCIQIpAggCKwI2AhECOAJHAh0CSwJLAi0CTQJRAi4CUwJTAjMCVQJXAjQCWQJbAjcCXQJmAjoCagJtAkQCcQJ+AkgDQANBAlYDQwNDAlgDRwNHAlkDSwNLAloDiAOIAlsAFwAAALgAAACyAAAArAAAAKYAAACsAAAAoAAAAKAAAACaAAAAlAAAAI4AAACIAAAAggAAAHwAAACaAAAAmgAAAHYAAACaAAAAcAAAAHAAAABwAAAAagAAAGQAAABeAAEAaQIWAAEAzAIWAAEAxAIWAAEAwwIWAAEAvgIOAAEAZAIWAAEAegIWAAEAuAIWAAEAzgIWAAEAigIWAAEAvgIWAAEAxQIWAAEAYQIWAAEAqwIWAAEAagIWAAEAygIWAAIABAOTA5cAAAOZA6AABQOrA7IADQO3A7gAFQAEAAAAAQAIAAEDTgKEAAEDSAAMAQgCcgJyAnICcgJyAnICcgJyAnICcgJyAnICcgJyAnICcgJyAnICcgJyAnICbAJyAmYCZgJmAmYCZgJmAmYCZgJmAmYCZgJmAmYCZgJmAmYCZgJgAmACYAJgAmACYAJgAmACYAJgAmACYAJaAloCWgJaAloCWgJaAloCWgJaAloCWgJaAloCWgJaAloCWgJaAlQCVAJUAlQCVAJUAlQCVAJUAlQCcgJyAnICZgJmAmYCZgJgAmACYAJaAloCWgJUAlQCVAJOAk4CTgJOAk4CTgJOAk4CTgJOAk4CTgJOAk4CTgJOAk4CTgJOAk4CTgJOAk4CSAJCAkICQgJCAkICQgJCAkICQgJCAkICQgJCAkICQgJCAkICPAI2AjYCNgI2AjYCNgI2AjYCNgI2AjYCNgI2AjACKgIqAioCKgIqAioCKgIqAioCKgIqAioCKgIqAioCKgIqAioCKgIkAiQCJAIkAiQCJAIkAiQCJAIkAiQCJAIkAiQCJAIkAiQCJAIkAiQCHgIeAh4CHgIeAh4CHgIeAh4CHgIeAh4CHgIeAh4CHgIeAh4CHgIeAk4CTgJOAk4CQgJCAkICQgI2AjYCNgI2AjYCNgIqAioCKgIkAiQCJAIkAh4CHgIeAh4CcgJmAmYCZgIYAmACYAJgAlQCVAJUAmYCYAJUAk4CQgJCAkICEgI2AjYCPAIkAh4CQgI2AjYAAQK+AAAAAQM0AAAAAQInAAAAAQIBAAAAAQIOAAAAAQNQAB4AAQDGAAAAAQCJAfgAAQHGAB4AAQMpAB4AAQI1AAAAAQGeAAAAAQHPAAIAAQDSAAAAAQI2AAAAAQKuAAAAAQKyAAAAAgAgAAEAFwAAACQANAAXAEIATQAoAIoAnAA0ALcAwABHAMcAyQBRAMsAzgBUANAA0gBYANYA2ABbAN0A3wBeAOMA+gBhAQYBFwB5ASQBMACLAVoBWgCYAW4BgACZAZcBvgCsAcQBxwDUAckBzADYAc4B0wDcAdgB2gDiAd8B5gDlAe0B7QDtAfUB9wDuAhECEQDxAhgCGQDyAisCKwD0AjACNgD1Aj4CQAD8AloCWgD/AmECYgEAAnUCdQECAnkCfQEDAAEAAAsKAAEAAQOmAAQAAAABAAgAAQIyAT4AAQHqAAwAawEsASwBLAEsASYBJgEmASABIAEgASABIAEaARoBGgEaARoBGgEaARoBGgEaARoBGgEaARoBGgEaARoBGgEaARoBGgEaARQBFAEUARQBFAEgARoBGgEaAQ4BCAEIAQgBAgECAQIA/AD8APwA/AD8APYA9gD2APYA9gD2APYA9gD2APYA9gD2APYA9gD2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B2QADAACBRgABAAABogFiAAXABwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD/7AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD/2P+2/+wAAAAAAAAAAAAA/7gAAP/EAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/+wAAAAA/97/9gAAAAD/7AAAAAAAAAAA/8gAAAAAAAAAAAAAAAAACgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP/8AAAAAP/2AAD/2AAAAAAAAAAAAAD/7AAA//YAAAAA/8oAAP/OAAAAAAAAAAD/tv+Q/9oAAAAAAAAAAAAAAAAAAP+g/9kAAP/vAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/9QAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD/8gAAAAAAAAAAAAAAAP/s/+z/7AAAAAAAAP/y/+wAAP/s//YAAP/YAAD/6AAA//b/8wAAAAAAAAAAAAAAAAAAAAAAAP/YAAAAAAAAAAAAAP+U/8oAAAAAAAAAAAAA/8QAAP+oAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP/YAAAAAAAA/84AAAAAAAAAAAAAAAD/4gAAAAAAAAAAAAoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP/eAAAAAAAAAAAAAAAAAAAAAP/QAAAAAAAAAAD/2AAAAAAAAAAAAAAAAAAAAAAAAAAA/7YAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA4AAAAAAAAAAP/s//YAAAAAAAAAAP/sAAAAAAAAAAD/1gAA//b/1QAAAAAAAAAAAAAAAAAA/+7/2AAA//T/8wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA//D/9//sAAAAAAAAAAAAAAAA/+wAAAAAAAAAAAAAAAAAAAAA/+wAAAAAAAAAAAAAAAAAAAAAAAAAAP/0/84AAP/2AAAAAAAA/+z/9gAAAAAAAAAAAAD/9gAAAAAAAAAAAAAAAAAAAAAAAAAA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AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/+//8v/7AAD/7P/6AAAAAAAAAAD/8wAAAAD/6AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP+2AAAAAAAAAAAAAAAAAAAAAAAOAAD/2AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/7YAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAOAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD/9gAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIwAA/+z/6P/K/+b/5gAAAAAAAP/YAAAAAAAA/5QAAP+o/8oAAAAA/8oAAP/4AAAAAP/2AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP/2AAAAAAAA/84AAAAAAAAAAAAAAAAAAAAAAAoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP+QAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA//D/5gAA/+j/5v+t/+IAAP/YAAAAAP/mAAD/8AAA/+D/sP/s/+b/0v/e/+z/8P/i/8T/4gAAAAAAAAAAAAAAAAAAAAAAAP/wAAAAAAAA/60AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP/mAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD/4P/q/+oAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/+AAAAAAAAAAAAAAAAAAAAAA/+oAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP/eAAD/0AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP+2AAAAAAAAAAAAAAAAAAAAAAAOAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACQAJAAAABQAA/9YAAAAA/+0AAP/2//P/1f/U/9j/6gAA/97/9v/k/+wAAP/2AAD/9gAAAAAAAAAAAAAAAAAA//YAAAAAAAAAAAAAAAAAAP/6AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD/7AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP/sAAAAAAAAAAAAAAAAAAAAAP/OAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/+IAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/+wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD/9gAAAAAAAAAAAAD/2AAAAAAAAP/2/84AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP/xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP/5AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA//YAAAAA/8wAAAAAAAAAAAAAAAAAAAAAABQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD/6AAAAAAAAAAAAAAAAAAAAAD/3AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/+f/0P/W/8n/2v+Q/8oAAP/UAAD/7P/x//YAAAAE/9gAAP/2/87/vP/I/+b/8v/W/7AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP/YAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/9wAAAAAAAAAAAAAAAAAAAAA/+wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD/9AAAAAD/9gAAAAAAAAAAAAAAAAAAAAD/5gAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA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AusAHgLsAuwAFwLwAvAAKgLzAvMAMAL2AvYAOQL3AvcAIwL4AvgAKAL5AvkAFwL6AvoAHgL8AvwAFwMAAwAAKgMCAwIAKQMDAwMAKAMEAwQAKQMFAwUANQMKAwoANgMaAxsAFwMcAxwALAMeAx4ALAMgAyAAJAMhAyEAJQMiAyIAJAMjAyMAJQMkAyUAKwMoAygAHwMyAzIALwM1AzUAMQNLA0sAJgNMA1sACwN7A3sAIwABANIABAAAAGQF+AXyBfgF+AX4BfgF+AX4BfgF+AX4BfgF+AX4BfgF+AX4BfgF+AX4BfgEKAXyBB4EHgQeBB4EHgQUBBQEFAQUBBQEFAX4BfgF+AX4BBQEDgQIAj4EDgI0AjQCNAI0BA4CLgIuAi4CLgIuAi4CLgIuAi4CLgIuAi4CLgIuBA4CLgIuAi4ECAXyBfIEHgQeBB4F+AX4BfgF8gQeBfIF8gXyBfIF8gXyBfgCNAI0AjQCNAI0Ai4CLgIuAi4CLgIuAgwB6gHIAZ4ECAABAGQAGAAZACQAJQAmACcAKAApACoAKwAsAC0ALgAvADAAMQAyADMANABKAHYAegCEAIUAhgCHAIgAiQCSAJMAlACVAJYAlwDLAMwAzQDOANgBAwEYATUBOgFeAV8BYAFhAWsBgQGCAYMBhAGFAYYBiAGJAYoBiwGMAY0BjgGPAcEB2wHcAd0B5wHuAe8B8AHyAfMB9QH2AfcB+QIGAhACEgITAhQCHgIfAjMCOQI6AjsCPAJPAlACUQJrAm8CcAJ4Au4DDAMgAyEDKAAKAJ3/ygCe/8oAn//KAKD/ygCh/8oAov/KANn/ygDa/8oA2//KAiL/ygAIAIX/zACG/8wAh//MAIj/zACJ/8wCBv/MAhv/zAIe/8wACACFAA4AhgAOAIcADgCIAA4AiQAOAgYADgIbAA4CHgAOAAgBaf/zAWr/8wFr//MBbP/zAW3/8wHq//MCT//zAlv/8wABAkj/uAACAkj/sAMg/+AAcgD8/8AA/f/AAP7/wAD//8ABAP/AAQH/wAEC/8ABA//AAQT/wAEF/8ABBv/AAQf/wAEI/8ABCf/AAQr/wAEL/8ABDP/AAQ3/wAEO/8ABD//AARD/wAER/8ABEv/AARP/wAEU/8ABFf/AARb/wAEX/8ABGf/AARr/wAEb/8ABHP/AAR3/wAEe/8ABH//AASD/wAFE/8ABRf/AAUb/wAFH/8ABSP/AAUn/wAFK/8ABS//AAUz/wAFN/8ABTv/AAU//wAFQ/8ABUf/AAVL/wAFT/8ABVP/AAVX/wAFW/8ABV//AAVj/wAFZ/8ABWv/AAV3/wAFi/8ABY//AAWT/wAFl/8ABZv/AAWf/wAGr/8ABrP/AAa3/wAGu/8ABr//AAbD/wAGx/8ABsv/AAbP/wAG0/8ABtf/AAbb/wAG3/8ABuP/AAbn/wAG6/8ABu//AAbz/wAG9/8ABvv/AAcj/wAHJ/8AByv/AAcv/wAHM/8ABzf/AAdX/wAHW/8AB1//AAeP/wAHk/8AB5f/AAeb/wAI3/8ACPv/AAj//wAJA/8ACQv/AAkv/wAJO/8ACUv/AAl7/wAJf/8ACYP/AAmr/wAJ1/8ACev/AAnv/wAABAw8AEgABAx0AKgACAw0ALAMPADYAAgH//64DDwAUAHIA/P/wAP3/8AD+//AA///wAQD/8AEB//ABAv/wAQP/8AEE//ABBf/wAQb/8AEH//ABCP/wAQn/8AEK//ABC//wAQz/8AEN//ABDv/wAQ//8AEQ//ABEf/wARL/8AET//ABFP/wARX/8AEW//ABF//wARn/8AEa//ABG//wARz/8AEd//ABHv/wAR//8AEg//ABRP/wAUX/8AFG//ABR//wAUj/8AFJ//ABSv/wAUv/8AFM//ABTf/wAU7/8AFP//ABUP/wAVH/8AFS//ABU//wAVT/8AFV//ABVv/wAVf/8AFY//ABWf/wAVr/8AFd//ABYv/wAWP/8AFk//ABZf/wAWb/8AFn//ABq//wAaz/8AGt//ABrv/wAa//8AGw//ABsf/wAbL/8AGz//ABtP/wAbX/8AG2//ABt//wAbj/8AG5//ABuv/wAbv/8AG8//ABvf/wAb7/8AHI//AByf/wAcr/8AHL//ABzP/wAc3/8AHV//AB1v/wAdf/8AHj//AB5P/wAeX/8AHm//ACN//wAj7/8AI///ACQP/wAkL/8AJL//ACTv/wAlL/8AJe//ACX//wAmD/8AJq//ACdf/wAnr/8AJ7//AAAQAk//MAAQBa//kAAQA8AAQAAAAZAVwBQgFcATwBPAE8ATwBXAFcAVwBMgFcAVwBXAFcAVwBPAE8ATwBPAE8APAAtgCUAHIAAQAZABkANgCEAV4BXwFgAWEB7gHvAfkCEAIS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") format("truetype");
  font-style: normal;
  font-weight: 600;
  font-display: swap;
}

.plugins-interface-root {
  font-family: "Apostrophe Sans", Arial, sans-serif;
  --plugins-bg: #f7f7f7;
  --plugins-surface: #ffffff;
  --plugins-surface-raised: #ffffff;
  --plugins-text: #171717;
  --plugins-strong: #202020;
  --plugins-muted: #737373;
  --plugins-muted-soft: #a3a3a3;
  --plugins-border: #e5e5e5;
  --plugins-border-strong: #cfcfcf;
  --plugins-hover: #ffffff;
  --plugins-hover-border: #e8e8e8;
  --plugins-sticky: rgba(247, 247, 247, 0.96);
  --plugins-fade-start: rgba(247, 247, 247, 0.76);
  --plugins-fade-mid: rgba(247, 247, 247, 0.30);
  --plugins-hover-shadow: 0 3px 14px rgba(0, 0, 0, 0.055);
  --plugins-dialog-shadow: 0 20px 60px rgba(0, 0, 0, 0.15);
  --plugins-menu-shadow: 0 14px 38px rgba(0, 0, 0, 0.13);
  --plugins-button-bg: #171717;
  --plugins-button-hover-bg: #303030;
  --plugins-button-text: #ffffff;
  --plugins-subtle-surface: #f5f5f5;
  --plugins-skeleton: #e5e5e5;
  --plugins-skeleton-muted: #f3f3f3;
  --plugins-success-text: #047857;
  --plugins-info-text: #0369a1;
  color: var(--plugins-text);
  background-color: var(--plugins-bg);
  color-scheme: light;
}

/* Keep static interface copy non-selectable while preserving editable fields. */
.plugins-interface-root,
.plugins-interface-root * {
  font-family: "Apostrophe Sans", Arial, sans-serif !important;
  -webkit-user-select: none;
  user-select: none;
  -webkit-user-drag: none;
}
.plugins-interface-root input,
.plugins-interface-root textarea,
.plugins-interface-root select,
.plugins-interface-root [contenteditable="true"] {
  -webkit-user-select: text !important;
  user-select: text !important;
  -webkit-user-drag: auto;
  color: var(--plugins-text);
  caret-color: currentColor;
}
.plugins-interface-root input::placeholder,
.plugins-interface-root textarea::placeholder {
  color: var(--plugins-muted-soft);
  opacity: 1;
}
.plugins-interface-root option {
  background: var(--plugins-surface);
  color: var(--plugins-text);
}

/* Surface tokens: map existing Tailwind classes onto the active app theme. */
.plugins-interface-root,
.plugins-interface-root [class~="bg-[#f7f7f7]"],
.plugins-interface-root [class~="bg-[#f7f7f7]/95"],
.plugins-interface-root [class~="bg-[#f7f7f7]/90"] {
  background-color: var(--plugins-bg) !important;
  color: var(--plugins-text) !important;
}
.plugins-interface-root [class~="bg-white"],
.plugins-interface-root [class~="bg-white/70"],
.plugins-interface-root [class~="bg-white/60"],
.plugins-interface-root [class~="bg-[#fbfbfb]"] {
  background-color: var(--plugins-surface) !important;
}
.plugins-interface-root [class~="bg-[#f2f2f2]"],
.plugins-interface-root [class~="bg-[#f1f1f1]"],
.plugins-interface-root [class~="bg-[#f3f3f3]"],
.plugins-interface-root [class~="bg-neutral-50"],
.plugins-interface-root [class~="bg-neutral-100"],
.plugins-interface-root [class~="hover:bg-neutral-50"]:hover,
.plugins-interface-root [class~="hover:bg-neutral-100"]:hover,
.plugins-interface-root [class~="hover:bg-white"]:hover,
.plugins-interface-root [class~="hover:bg-black/[0.045]"]:hover,
.plugins-interface-root [class~="hover:bg-black/[0.05]"]:hover,
.plugins-interface-root [class~="hover:bg-black/[0.055]"]:hover,
.plugins-interface-root [class~="disabled:bg-[#f3f3f3]"]:disabled {
  background-color: var(--plugins-subtle-surface) !important;
}
.plugins-interface-root [class~="hover:bg-neutral-800"]:hover {
  background-color: var(--plugins-button-hover-bg) !important;
}
.plugins-interface-root [class~="bg-neutral-400"] {
  background-color: var(--plugins-muted-soft) !important;
}
.plugins-interface-root [class~="bg-neutral-200"] {
  background-color: var(--plugins-skeleton) !important;
}
.plugins-interface-root [class~="bg-neutral-100"] {
  background-color: var(--plugins-skeleton-muted) !important;
}
.plugins-interface-root [class~="bg-[#171717]"],
.plugins-interface-root [class~="bg-black"] {
  background-color: var(--plugins-button-bg) !important;
  color: var(--plugins-button-text) !important;
}

/* Text tokens: preserve hierarchy and maintain contrast in both themes. */
.plugins-interface-root [class~="text-[#171717]"],
.plugins-interface-root [class~="text-[#181818]"],
.plugins-interface-root [class~="text-[#202020]"],
.plugins-interface-root [class~="text-[#242424]"],
.plugins-interface-root [class~="text-[#303030]"],
.plugins-interface-root [class~="text-[#333]"] {
  color: var(--plugins-strong) !important;
}
.plugins-interface-root .text-neutral-900,
.plugins-interface-root .text-neutral-800 {
  color: var(--plugins-strong) !important;
}
.plugins-interface-root .text-neutral-700,
.plugins-interface-root .text-neutral-600,
.plugins-interface-root .text-neutral-500 {
  color: var(--plugins-muted) !important;
}
.plugins-interface-root .text-neutral-400,
.plugins-interface-root [class~="text-[#c7c7c7]"] {
  color: var(--plugins-muted-soft) !important;
}
.plugins-interface-root .text-emerald-700 {
  color: var(--plugins-success-text) !important;
}
.plugins-interface-root .text-sky-700 {
  color: var(--plugins-info-text) !important;
}
.plugins-interface-root [class~="text-white"] {
  color: var(--plugins-button-text) !important;
}
.plugins-interface-root [class~="hover:text-black"]:hover {
  color: var(--plugins-strong) !important;
}
.plugins-interface-root [class~="disabled:text-[#c7c7c7]"]:disabled {
  color: var(--plugins-muted-soft) !important;
}

/* Borders and separators. */
.plugins-interface-root [class~="border-[#d4d4d4]"],
.plugins-interface-root [class~="border-[#dedede]"],
.plugins-interface-root [class~="border-[#e4e4e4]"],
.plugins-interface-root [class~="border-[#e5e5e5]"],
.plugins-interface-root [class~="border-[#e7e7e7]"],
.plugins-interface-root [class~="border-[#e8e8e8]"],
.plugins-interface-root [class~="border-[#ededed]"],
.plugins-interface-root [class~="disabled:border-[#ededed]"]:disabled,
.plugins-interface-root [class~="border-black/[0.04]"],
.plugins-interface-root [class~="border-black/[0.055]"],
.plugins-interface-root [class~="border-black/[0.07]"],
.plugins-interface-root [class~="border-black/[0.08]"],
.plugins-interface-root [class~="border-black/[0.09]"] {
  border-color: var(--plugins-border) !important;
}
.plugins-interface-root [class~="divide-black/[0.07]"] > :not([hidden]) ~ :not([hidden]) {
  border-color: var(--plugins-border) !important;
}
.plugins-interface-root [class~="focus:border-black/30"]:focus,
.plugins-interface-root [class~="focus-within:border-black/25"]:focus-within {
  border-color: var(--plugins-border-strong) !important;
}

.plugins-interface-root [class~="decoration-neutral-300"] {
  text-decoration-color: var(--plugins-border-strong) !important;
}

/* Component-specific surfaces. */
.plugins-interface-root .plugin-mark {
  background: #ffffff !important;
  border-color: var(--plugins-border) !important;
}
.plugins-interface-root .plugin-row {
  min-height: 112px;
  padding: 14px 16px;
  border: 1px solid var(--plugins-border);
  border-radius: 18px;
  background: var(--plugins-surface) !important;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.025);
}
.plugins-interface-root .plugin-row:hover,
.plugins-interface-root .plugin-row:focus-within {
  background: var(--plugins-hover) !important;
  border-color: var(--plugins-hover-border) !important;
  box-shadow: var(--plugins-hover-shadow) !important;
}
.plugins-interface-root .plugin-mark {
  width: 48px;
  height: 48px;
  flex-basis: 48px;
  border-radius: 14px;
}
.plugins-interface-root .plugin-row-name {
  color: var(--plugins-strong) !important;
  font-size: 18px;
  line-height: 1.3;
}
.plugins-interface-root .plugin-row-description {
  color: var(--plugins-muted) !important;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  white-space: normal;
  overflow-wrap: anywhere;
  font-size: 15px;
  line-height: 1.5;
}
.plugins-interface-root .plugins-arc-loader {
  display: flex;
  min-height: 190px;
  width: 100%;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 14px;
}
.plugins-interface-root .plugins-arc-spinner {
  display: block;
  width: 36px;
  height: 36px;
  border: 3px solid var(--plugins-border);
  border-top-color: var(--plugins-strong);
  border-right-color: transparent;
  border-radius: 50%;
  animation: plugins-arc-spin 1.25s linear infinite;
}
@keyframes plugins-arc-spin {
  to { transform: rotate(360deg); }
}
@media (prefers-reduced-motion: reduce) {
  .plugins-interface-root .plugins-arc-spinner { animation-duration: 1.25s; }
}
.plugins-interface-root .plugins-search-sticky {
  position: sticky;
  top: 0;
  z-index: 30;
  isolation: isolate;
  background-color: var(--plugins-sticky) !important;
  box-shadow: 0 8px 18px -18px rgba(0, 0, 0, 0.38);
}
.plugins-interface-root .plugins-workspace-scroll {
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior-y: contain;
  scrollbar-gutter: stable;
  -webkit-overflow-scrolling: touch;
  scroll-padding-top: 132px;
}
.plugins-interface-root .plugins-search-field {
  background-color: var(--plugins-surface) !important;
  border-color: var(--plugins-border) !important;
}
.plugins-interface-root .plugins-page-subtitle {
  color: var(--plugins-muted) !important;
}
.plugins-interface-root .plugins-nav-shell {
  display: inline-flex;
  width: fit-content;
  max-width: 100%;
  align-items: center;
  gap: 9px;
  padding: 0;
  border: 0;
  background: transparent;
}
.plugins-interface-root .plugins-nav-group {
  position: relative;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  flex: 0 0 auto;
  min-width: 0;
  padding: 4px;
  border: 1px solid var(--plugins-border);
  border-radius: 9999px;
  background: var(--plugins-subtle-surface);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.035), inset 0 1px 0 rgba(255, 255, 255, 0.55);
  isolation: isolate;
}
.plugins-interface-root .plugins-nav-group-primary {
  width: 132px;
}
.plugins-interface-root .plugins-nav-group-secondary {
  width: 154px;
}
.plugins-interface-root .plugins-nav-divider {
  background: var(--plugins-border-strong);
  opacity: 0.7;
}
.plugins-interface-root .plugins-nav-slider {
  position: absolute;
  z-index: 0;
  top: 2px;
  bottom: 2px;
  left: 2px;
  width: calc(50% - 2px);
  border: 1px solid rgba(0, 0, 0, 0.045);
  border-radius: 9999px;
  background: var(--plugins-surface);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.10), 0 1px 1px rgba(0, 0, 0, 0.035);
  pointer-events: none;
  transition: transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1);
  will-change: transform;
}
.plugins-interface-root .plugins-nav-slider.is-second {
  transform: translateX(100%);
}
.plugins-interface-root .plugins-nav-pill {
  position: relative;
  z-index: 1;
  display: inline-flex;
  min-width: 0;
  min-height: 31px;
  align-items: center;
  justify-content: center;
  padding: 0 12px;
  border: 0;
  border-radius: 9999px;
  color: var(--plugins-muted);
  background: transparent;
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  transition: color 160ms ease;
}
.plugins-interface-root .plugins-nav-pill:hover:not(.is-active) {
  color: var(--plugins-strong);
}
.plugins-interface-root .plugins-nav-pill.is-active {
  color: var(--plugins-strong);
  background: transparent;
}
.plugins-interface-root .plugins-nav-pill:focus-visible {
  outline: 2px solid var(--plugins-muted-soft);
  outline-offset: 1px;
}
@media (max-width: 420px) {
  .plugins-interface-root .plugins-nav-shell {
    gap: 6px;
  }
  .plugins-interface-root .plugins-nav-group-primary {
    width: 120px;
  }
  .plugins-interface-root .plugins-nav-group-secondary {
    width: 142px;
  }
  .plugins-interface-root .plugins-nav-pill {
    padding-inline: 8px;
    font-size: 10px;
  }
}
.plugins-interface-root .plugins-search-fade {
  height: 28px;
  background: linear-gradient(
    to bottom,
    var(--plugins-fade-start) 0%,
    var(--plugins-fade-mid) 52%,
    transparent 100%
  ) !important;
}
.plugins-interface-root .installed-count-active {
  background-color: color-mix(in srgb, var(--plugins-button-text) 12%, transparent) !important;
  color: var(--plugins-button-text) !important;
}

/* Popovers and custom-integration dialogs. */
.plugins-interface-root [class~="shadow-[0_14px_38px_rgba(0,0,0,0.13)]"] {
  box-shadow: var(--plugins-menu-shadow) !important;
}
.plugins-interface-root [class~="shadow-[0_20px_60px_rgba(0,0,0,0.15)]"] {
  box-shadow: var(--plugins-dialog-shadow) !important;
}
.plugins-interface-root [class~="shadow-[0_2px_10px_rgba(0,0,0,0.025)]"] {
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.025) !important;
}
.plugins-interface-root [class~="bg-black/20"] {
  background-color: rgba(0, 0, 0, 0.28) !important;
}

/* Plugin detail screen foundation (Stage 3, Task 17): flat layout, no information cards. */
.plugins-interface-root .plugin-detail-page {
  min-width: 0;
}
.plugins-interface-root .plugin-detail-hero {
  min-width: 0;
  padding: 0 0 28px;
  border-bottom: 1px solid var(--plugins-border);
}
.plugins-interface-root .plugin-detail-name,
.plugins-interface-root .plugin-detail-section-title {
  color: var(--plugins-strong) !important;
}
.plugins-interface-root .plugin-detail-section-title {
  font-size: 15px;
  font-weight: 650;
  letter-spacing: -0.02em;
}
.plugins-interface-root .plugin-detail-summary {
  color: var(--plugins-muted) !important;
}
.plugins-interface-root .plugin-detail-status-chip {
  display: inline-flex;
  align-items: center;
  min-height: 34px;
  border-radius: 999px;
  padding: 0 12px;
  font-size: 11px;
  font-weight: 650;
  white-space: nowrap;
}
.plugins-interface-root .plugin-detail-status-installed {
  background: color-mix(in srgb, var(--plugins-success-text) 13%, transparent);
  color: var(--plugins-success-text);
}
.plugins-interface-root .plugin-detail-install-button {
  background: var(--plugins-button-bg) !important;
  color: var(--plugins-button-text) !important;
}
.plugins-interface-root .plugin-detail-install-button:hover:not(:disabled) {
  background: var(--plugins-button-hover-bg) !important;
}
.plugins-interface-root .plugin-detail-remove-button {
  border-color: var(--plugins-border-strong) !important;
  color: var(--plugins-strong) !important;
  background: transparent !important;
}
.plugins-interface-root .plugin-detail-remove-button:hover:not(:disabled) {
  background: var(--plugins-subtle-surface) !important;
}
.plugins-interface-root .plugin-detail-connect-button {
  border-color: var(--plugins-border-strong) !important;
  color: var(--plugins-muted-soft) !important;
  background: transparent !important;
}
.plugins-interface-root .plugin-detail-section {
  min-width: 0;
  padding: 24px 0;
  border-bottom: 1px solid var(--plugins-border);
}
.plugins-interface-root .plugin-detail-info-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 24px;
  min-width: 0;
  padding: 13px 0;
  border-bottom: 1px solid var(--plugins-border);
  font-size: 12px;
  line-height: 1.55;
}
.plugins-interface-root .plugin-detail-info-row:last-child {
  border-bottom: 0;
}
.plugins-interface-root .plugin-detail-info-row dt {
  flex: 0 0 38%;
  color: var(--plugins-muted);
}
.plugins-interface-root .plugin-detail-info-row dd {
  min-width: 0;
  color: var(--plugins-strong);
  text-align: right;
  font-weight: 550;
}
.plugins-interface-root .plugin-detail-footnote {
  color: var(--plugins-muted);
}
.plugins-interface-root .plugin-detail-link {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  max-width: 520px;
  color: var(--plugins-strong);
  font-size: 12px;
  font-weight: 550;
  text-decoration: none;
}
.plugins-interface-root .plugin-detail-link:hover {
  color: var(--plugins-muted);
  text-decoration: underline;
  text-underline-offset: 3px;
}
@container plugins-workspace (max-width: 520px) {
  .plugins-interface-root .plugin-detail-hero {
    padding-bottom: 22px;
  }
  .plugins-interface-root .plugin-detail-hero .plugin-mark {
    width: 54px;
    height: 54px;
    flex-basis: 54px;
    border-radius: 15px;
    padding: 8px;
  }
  .plugins-interface-root .plugin-detail-actions {
    width: 100%;
  }
  .plugins-interface-root .plugin-detail-actions > button {
    flex: 1 1 auto;
    min-width: 0 !important;
  }
  .plugins-interface-root .plugin-detail-info-row {
    gap: 12px;
  }
  .plugins-interface-root .plugin-detail-info-row dt {
    flex-basis: 42%;
  }
}

/* Stage 3 Task 17: flat, information-first app detail layout. Only the app preview is a framed display area. */
.plugins-interface-root .plugin-detail-page { min-width: 0; }
.plugins-interface-root .plugin-detail-hero { min-width: 0; padding: 0 0 26px; border-bottom: 1px solid var(--plugins-border); }
.plugins-interface-root .plugin-detail-name,
.plugins-interface-root .plugin-detail-section-title,
.plugins-interface-root .plugin-detail-subheading { color: var(--plugins-strong) !important; }
.plugins-interface-root .plugin-detail-section-title { font-size: 15px; font-weight: 650; letter-spacing: -0.02em; }
.plugins-interface-root .plugin-detail-subheading { font-size: 12px; font-weight: 600; }
.plugins-interface-root .plugin-detail-summary,
.plugins-interface-root .plugin-detail-muted { color: var(--plugins-muted) !important; }
.plugins-interface-root .plugin-detail-body { color: var(--plugins-text) !important; }
.plugins-interface-root .plugin-detail-status-chip { display: inline-flex; align-items: center; min-height: 34px; border-radius: 999px; padding: 0 12px; font-size: 11px; font-weight: 650; white-space: nowrap; }
.plugins-interface-root .plugin-detail-status-installed { background: color-mix(in srgb, var(--plugins-success-text) 13%, transparent); color: var(--plugins-success-text); }
.plugins-interface-root .plugin-detail-connected-label { color: var(--plugins-success-text); }
.plugins-interface-root .plugin-detail-install-button { background: var(--plugins-button-bg) !important; color: var(--plugins-button-text) !important; }
.plugins-interface-root .plugin-detail-install-button:hover:not(:disabled) { background: var(--plugins-button-hover-bg) !important; }
.plugins-interface-root .plugin-detail-remove-button,
.plugins-interface-root .plugin-detail-more-button { border-color: var(--plugins-border-strong) !important; color: var(--plugins-strong) !important; background: transparent !important; }
.plugins-interface-root .plugin-detail-remove-button:hover:not(:disabled),
.plugins-interface-root .plugin-detail-more-button:hover { background: var(--plugins-subtle-surface) !important; }
.plugins-interface-root .plugin-detail-more-menu { background: var(--plugins-surface-raised); border-color: var(--plugins-border); box-shadow: var(--plugins-menu-shadow); }
.plugins-interface-root .plugin-detail-menu-item { color: var(--plugins-strong); text-decoration: none; }
.plugins-interface-root .plugin-detail-menu-item:hover { background: var(--plugins-subtle-surface); }
.plugins-interface-root .plugin-detail-section { min-width: 0; padding: 24px 0; border-bottom: 1px solid var(--plugins-border); }
.plugins-interface-root .plugin-detail-preview { overflow: hidden; border: 1px solid var(--plugins-border); border-radius: 18px; background: var(--plugins-surface-raised); }
.plugins-interface-root .plugin-detail-preview-track { display: flex; gap: 0; overflow-x: auto; overscroll-behavior-x: contain; scroll-snap-type: x mandatory; scrollbar-width: thin; }
.plugins-interface-root .plugin-detail-preview-slide { flex: 0 0 100%; min-width: 0; margin: 0; scroll-snap-align: start; }
.plugins-interface-root .plugin-detail-preview-slide img { display: block; width: 100%; max-height: 390px; aspect-ratio: 16 / 8; object-fit: contain; background: var(--plugins-surface); }
.plugins-interface-root .plugin-detail-preview-empty { display: flex; min-height: 190px; align-items: center; justify-content: center; gap: 16px; padding: 28px; color: var(--plugins-muted); }
.plugins-interface-root .plugin-detail-preview-empty .plugin-mark { width: 54px; height: 54px; flex-basis: 54px; }
.plugins-interface-root .plugin-detail-prompt-list,
.plugins-interface-root .plugin-detail-bullet-list { display: flex; flex-direction: column; gap: 10px; padding: 0; margin-bottom: 0; list-style: none; }
.plugins-interface-root .plugin-detail-prompt-list li { padding: 11px 0; border-bottom: 1px solid var(--plugins-border); color: var(--plugins-text); font-size: 12px; line-height: 1.6; }
.plugins-interface-root .plugin-detail-prompt-list li:last-child { border-bottom: 0; }
.plugins-interface-root .plugin-detail-bullet-list li { position: relative; padding-left: 17px; color: var(--plugins-text); font-size: 12px; line-height: 1.65; }
.plugins-interface-root .plugin-detail-bullet-list li::before { position: absolute; top: 0.62em; left: 2px; width: 5px; height: 5px; border-radius: 50%; background: var(--plugins-muted-soft); content: ""; }
.plugins-interface-root .plugin-detail-ordered-list { counter-reset: plugin-usage-step; }
.plugins-interface-root .plugin-detail-ordered-list li { counter-increment: plugin-usage-step; }
.plugins-interface-root .plugin-detail-ordered-list li::before { top: 0; width: auto; height: auto; background: transparent; color: var(--plugins-muted); content: counter(plugin-usage-step) "."; font-size: 11px; }
.plugins-interface-root .plugin-detail-app-row { display: flex; min-width: 0; align-items: center; justify-content: space-between; gap: 14px; padding: 14px 0; border-bottom: 1px solid var(--plugins-border); }
.plugins-interface-root .plugin-detail-app-row:last-child { border-bottom: 0; }
.plugins-interface-root .plugin-detail-app-logo,
.plugins-interface-root .plugin-detail-app-logo-fallback { display: flex; width: 38px; height: 38px; flex: 0 0 38px; align-items: center; justify-content: center; border: 1px solid var(--plugins-border); border-radius: 11px; object-fit: contain; background: #fff; padding: 6px; }
.plugins-interface-root .plugin-detail-app-logo-fallback { color: #555; font-size: 13px; font-weight: 650; }
.plugins-interface-root .plugin-detail-app-name { color: var(--plugins-strong); font-size: 12px; font-weight: 600; }
.plugins-interface-root .plugin-detail-info-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 24px; min-width: 0; padding: 13px 0; border-bottom: 1px solid var(--plugins-border); font-size: 12px; line-height: 1.55; }
.plugins-interface-root .plugin-detail-info-row:last-child { border-bottom: 0; }
.plugins-interface-root .plugin-detail-info-row dt { flex: 0 0 38%; color: var(--plugins-muted); }
.plugins-interface-root .plugin-detail-info-row dd { display: flex; min-width: 0; justify-content: flex-end; align-items: flex-start; gap: 7px; color: var(--plugins-strong); text-align: right; font-weight: 550; overflow-wrap: anywhere; }
.plugins-interface-root .plugin-detail-info-link,
.plugins-interface-root .plugin-detail-inline-link { display: inline-flex; align-items: center; justify-content: flex-end; gap: 7px; color: var(--plugins-strong); text-decoration: none; }
.plugins-interface-root .plugin-detail-info-link:hover,
.plugins-interface-root .plugin-detail-inline-link:hover { text-decoration: underline; text-underline-offset: 3px; }
.plugins-interface-root .plugin-detail-disclosure { min-width: 0; padding: 25px 0 8px; }
.plugins-interface-root .plugin-detail-disclosure .plugin-detail-section-title { font-size: 14px; }
@container plugins-workspace (max-width: 520px) {
  .plugins-interface-root .plugin-detail-hero { padding-bottom: 21px; }
  .plugins-interface-root .plugin-detail-actions { width: 100%; justify-content: flex-end; }
  .plugins-interface-root .plugin-detail-info-row { gap: 12px; }
  .plugins-interface-root .plugin-detail-info-row dt { flex-basis: 38%; }
  .plugins-interface-root .plugin-detail-preview-empty { min-height: 150px; padding: 20px; }
  .plugins-interface-root .plugin-detail-preview-slide img { min-height: 150px; aspect-ratio: 16 / 10; }
}

/* Explicit theme values are set on this root by the app-theme observer. */
.plugins-interface-root[data-theme="light"] {
  --plugins-bg: #f7f7f7;
  --plugins-surface: #ffffff;
  --plugins-surface-raised: #ffffff;
  --plugins-text: #171717;
  --plugins-strong: #202020;
  --plugins-muted: #737373;
  --plugins-muted-soft: #a3a3a3;
  --plugins-border: #e5e5e5;
  --plugins-border-strong: #cfcfcf;
  --plugins-hover: #ffffff;
  --plugins-hover-border: #e8e8e8;
  --plugins-sticky: rgba(247, 247, 247, 0.96);
  --plugins-fade-start: rgba(247, 247, 247, 0.76);
  --plugins-fade-mid: rgba(247, 247, 247, 0.30);
  --plugins-hover-shadow: 0 3px 14px rgba(0, 0, 0, 0.055);
  --plugins-dialog-shadow: 0 20px 60px rgba(0, 0, 0, 0.15);
  --plugins-menu-shadow: 0 14px 38px rgba(0, 0, 0, 0.13);
  --plugins-button-bg: #171717;
  --plugins-button-hover-bg: #303030;
  --plugins-button-text: #ffffff;
  --plugins-subtle-surface: #f5f5f5;
  --plugins-skeleton: #e5e5e5;
  --plugins-skeleton-muted: #f3f3f3;
  --plugins-success-text: #047857;
  --plugins-info-text: #0369a1;
  color-scheme: light;
}
.plugins-interface-root[data-theme="dark"] {
  --plugins-bg: #111214;
  --plugins-surface: #1b1e23;
  --plugins-surface-raised: #20242b;
  --plugins-text: #f1f3f5;
  --plugins-strong: #f4f6f8;
  --plugins-muted: #b0b6c0;
  --plugins-muted-soft: #929ba8;
  --plugins-border: #373d47;
  --plugins-border-strong: #596271;
  --plugins-hover: #242830;
  --plugins-hover-border: #424956;
  --plugins-sticky: rgba(17, 18, 20, 0.97);
  --plugins-fade-start: rgba(17, 18, 20, 0.86);
  --plugins-fade-mid: rgba(17, 18, 20, 0.42);
  --plugins-hover-shadow: 0 5px 18px rgba(0, 0, 0, 0.24);
  --plugins-dialog-shadow: 0 20px 60px rgba(0, 0, 0, 0.42);
  --plugins-menu-shadow: 0 14px 38px rgba(0, 0, 0, 0.38);
  --plugins-button-bg: #f0f2f5;
  --plugins-button-hover-bg: #e1e5ea;
  --plugins-button-text: #15171a;
  --plugins-subtle-surface: #272c33;
  --plugins-skeleton: #303640;
  --plugins-skeleton-muted: #252a31;
  --plugins-success-text: #6ee7b7;
  --plugins-info-text: #7dd3fc;
  color-scheme: dark;
}

/* Stable scrolling and low-cost transitions across Installed/Connected views. */
.plugins-interface-root .plugins-workspace-scroll {
  scrollbar-gutter: stable;
  overflow-anchor: none;
  scroll-behavior: auto;
}
.plugins-interface-root .plugins-workspace-content {
  min-height: 100%;
}
.plugins-interface-root .plugins-view-transition {
  contain: paint;
  overflow-anchor: none;
}
.plugins-interface-root .plugins-view-transition[data-view="installed"],
.plugins-interface-root .plugins-view-transition[data-view="connected"] {
  animation: plugins-installed-enter 160ms cubic-bezier(0.22, 0.72, 0.2, 1) both;
}
@keyframes plugins-installed-enter {
  from { opacity: 0; transform: translate3d(0, 5px, 0); }
  to { opacity: 1; transform: translate3d(0, 0, 0); }
}
@media (prefers-reduced-motion: reduce) {
  .plugins-interface-root .plugins-view-transition[data-view="installed"],
  .plugins-interface-root .plugins-view-transition[data-view="connected"] {
    animation: none;
  }
}

/* Responsive layout is based on the Plugins workspace width. This matters when
   the chat sidebar reduces the available panel width on desktop/tablet screens. */
.plugins-interface-root {
  container-name: plugins-workspace;
  container-type: inline-size;
}
.plugins-interface-root .plugins-plugin-grid {
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
}
.plugins-interface-root .plugins-carousel-card {
  width: min(86cqw, 390px);
  min-width: 0;
}
.plugins-interface-root .plugin-row,
.plugins-interface-root .plugin-row > button,
.plugins-interface-root .plugin-row-name,
.plugins-interface-root .plugin-row-description {
  min-width: 0;
}
.plugins-interface-root .plugin-row-action {
  flex: 0 0 36px;
}
.plugins-interface-root .plugins-add-menu {
  max-width: calc(100cqw - 24px);
}
.plugins-interface-root .plugin-dialog-overlay {
  padding: max(12px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));
}
.plugins-interface-root .plugin-dialog-panel {
  max-height: min(100%, calc(100dvh - 24px));
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
}

@container plugins-workspace (min-width: 760px) {
  .plugins-interface-root .plugins-plugin-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@container plugins-workspace (max-width: 759px) {
  .plugins-interface-root .plugins-workspace-content {
    max-width: none;
    padding-right: 20px !important;
    padding-left: 20px !important;
  }
  .plugins-interface-root .plugins-search-sticky {
    margin-right: -20px !important;
    margin-left: -20px !important;
    padding-right: 20px !important;
    padding-left: 20px !important;
  }
  .plugins-interface-root .plugins-detail-toolbar {
    padding-right: 20px !important;
    padding-left: 20px !important;
  }
  .plugins-interface-root .plugins-detail-content {
    padding-right: 20px !important;
    padding-left: 20px !important;
  }
  .plugins-interface-root .plugins-plugin-grid {
    grid-template-columns: minmax(0, 1fr) !important;
  }
  .plugins-interface-root .plugin-detail-header {
    flex-direction: column !important;
    align-items: stretch !important;
  }
  .plugins-interface-root .plugin-detail-actions {
    width: 100%;
  }
  .plugins-interface-root .plugin-detail-actions > button {
    flex: 1 1 0;
    min-width: 0 !important;
  }
}

@container plugins-workspace (max-width: 520px) {
  .plugins-interface-root .plugins-workspace-content {
    padding-right: 14px !important;
    padding-left: 14px !important;
    padding-top: 20px !important;
    padding-bottom: 32px !important;
  }
  .plugins-interface-root .plugins-search-sticky {
    margin-right: -14px !important;
    margin-left: -14px !important;
    padding-right: 14px !important;
    padding-left: 14px !important;
  }
  .plugins-interface-root .plugins-detail-toolbar {
    padding-right: 14px !important;
    padding-left: 14px !important;
  }
  .plugins-interface-root .plugins-detail-content {
    padding-right: 14px !important;
    padding-left: 14px !important;
    padding-top: 24px !important;
  }
  .plugins-interface-root .plugins-page-header {
    align-items: center;
    gap: 10px;
  }
  .plugins-interface-root .plugins-page-title {
    font-size: 23px !important;
    line-height: 1.15;
    overflow-wrap: anywhere;
  }
  .plugins-interface-root .plugins-page-actions {
    gap: 6px;
  }
  .plugins-interface-root .plugins-category-heading {
    flex-wrap: wrap;
    row-gap: 4px;
  }
  .plugins-interface-root .plugins-category-heading h2 {
    flex: 0 1 auto;
    overflow-wrap: anywhere;
  }
  .plugins-interface-root .plugins-carousel-heading {
    align-items: flex-start;
    flex-wrap: wrap;
    row-gap: 8px;
  }
  .plugins-interface-root .plugins-carousel-heading > :last-child {
    margin-left: auto;
  }
  .plugins-interface-root .plugin-row {
    min-height: 104px;
    gap: 10px;
    padding: 12px;
    border-radius: 18px;
  }
  .plugins-interface-root .plugin-row-name {
    font-size: 18px;
  }
  .plugins-interface-root .plugin-row-description {
    font-size: 16px;
    line-height: 1.5;
    white-space: normal;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
  }
  .plugins-interface-root .plugin-mark {
    width: 42px;
    height: 42px;
    flex-basis: 42px;
  }
  .plugins-interface-root .plugins-add-menu {
    width: min(246px, calc(100cqw - 28px));
  }
  .plugins-interface-root .plugin-dialog-panel {
    padding: 20px !important;
    border-radius: 18px !important;
  }
  .plugins-interface-root .plugin-dialog-panel form > div:last-child {
    flex-wrap: wrap;
  }
  .plugins-interface-root .plugin-dialog-panel form > div:last-child > button {
    flex: 1 1 100px;
  }
}

@container plugins-workspace (max-width: 360px) {
  .plugins-interface-root .plugins-workspace-content {
    padding-right: 10px !important;
    padding-left: 10px !important;
  }
  .plugins-interface-root .plugins-search-sticky {
    margin-right: -10px !important;
    margin-left: -10px !important;
    padding-right: 10px !important;
    padding-left: 10px !important;
  }
  .plugins-interface-root .plugins-detail-toolbar,
  .plugins-interface-root .plugins-detail-content {
    padding-right: 10px !important;
    padding-left: 10px !important;
  }
  .plugins-interface-root .plugins-page-title {
    font-size: 21px !important;
  }
  .plugins-interface-root .plugins-search-field {
    gap: 5px;
    padding-right: 8px;
    padding-left: 10px;
  }
  .plugins-interface-root .plugins-carousel-card {
    width: min(88cqw, 390px);
  }
  .plugins-interface-root .plugin-detail-actions {
    gap: 6px;
  }
  .plugins-interface-root .plugin-detail-actions > button {
    padding-right: 10px !important;
    padding-left: 10px !important;
    font-size: 10px;
  }
}

/* Reveal row actions on touch devices; hover-only controls are not discoverable there. */
@media (hover: none), (pointer: coarse) {
  .plugins-interface-root .plugin-row-action {
    opacity: 1 !important;
  }
}

@media (max-width: 420px) {
  .plugins-interface-root .plugin-dialog-overlay {
    padding: 10px !important;
  }
  .plugins-interface-root .plugin-dialog-panel {
    max-height: calc(100dvh - 20px);
  }
}

/* Final responsive hardening for narrow chat panes and touch-first devices. */
.plugins-interface-root,
.plugins-interface-root * {
  box-sizing: border-box;
}
.plugins-interface-root {
  width: 100%;
  min-width: 0;
  max-width: 100%;
}
.plugins-interface-root .plugins-workspace-scroll,
.plugins-interface-root .plugins-detail-scroll,
.plugins-interface-root .plugins-workspace-content,
.plugins-interface-root .plugins-detail-content,
.plugins-interface-root .plugins-plugin-grid,
.plugins-interface-root .plugins-plugin-grid > * {
  min-width: 0;
  max-width: 100%;
}
.plugins-interface-root .plugins-workspace-scroll,
.plugins-interface-root .plugins-detail-scroll {
  overflow-x: hidden;
  overscroll-behavior-x: none;
  -webkit-overflow-scrolling: touch;
}
.plugins-interface-root .plugin-row {
  width: 100%;
  max-width: 100%;
}
.plugins-interface-root .plugin-row > button:first-child {
  flex: 1 1 0%;
  min-width: 0;
}
.plugins-interface-root .plugin-row-action {
  min-width: 36px;
  min-height: 36px;
}
.plugins-interface-root .plugin-dialog-panel {
  width: 100%;
  min-width: 0;
  max-width: min(430px, 100%);
}

@container plugins-workspace (max-width: 520px) {
  .plugins-interface-root .plugins-page-header {
    flex-wrap: wrap;
    align-items: center;
  }
  .plugins-interface-root .plugins-page-title {
    flex: 1 1 150px;
  }
  .plugins-interface-root .plugins-page-actions {
    flex: 0 0 auto;
  }
  .plugins-interface-root .plugin-row {
    min-height: 104px;
    border-radius: 18px;
  }
  .plugins-interface-root .plugin-row-action {
    width: 40px;
    height: 40px;
    min-width: 40px;
    min-height: 40px;
    flex-basis: 40px;
  }
  .plugins-interface-root .plugins-detail-content dl > div {
    gap: 12px;
  }
  .plugins-interface-root .plugins-detail-content dl > div > dd {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .plugins-interface-root .plugins-search-field input {
    min-width: 36px;
    font-size: 16px !important;
  }
  .plugins-interface-root .plugin-dialog-panel input,
  .plugins-interface-root .plugin-dialog-panel textarea,
  .plugins-interface-root .plugin-dialog-panel select {
    font-size: 16px !important;
  }
}

@container plugins-workspace (max-width: 360px) {
  .plugins-interface-root .plugins-page-header {
    align-items: flex-start;
  }
  .plugins-interface-root .plugins-page-title {
    flex-basis: 130px;
  }
  .plugins-interface-root .plugins-page-actions > button,
  .plugins-interface-root .plugins-page-actions > div > button {
    min-height: 38px;
  }
  .plugins-interface-root .plugin-row {
    gap: 8px;
    padding-right: 10px;
    padding-left: 10px;
  }
  .plugins-interface-root .plugin-mark {
    width: 38px;
    height: 38px;
    flex-basis: 38px;
  }
  .plugins-interface-root .plugin-row-action {
    width: 38px;
    height: 38px;
    min-width: 38px;
    min-height: 38px;
    flex-basis: 38px;
  }
  .plugins-interface-root .plugin-detail-actions > button {
    min-height: 42px;
  }
}

/* Touch targets remain discoverable without relying on hover. */
@media (hover: none), (pointer: coarse) {
  .plugins-interface-root .plugin-row-action {
    opacity: 1 !important;
  }
}
`;

export default function PluginsInterface({ onOpenSidebar, onPluginAction }: PluginsInterfaceProps) {
  const [plugins, setPlugins] = useState<PluginItem[]>(starterPlugins);
  const [initialLoading, setInitialLoading] = useState(true);
  const [addedPlugins, setAddedPlugins] = useState<string[]>([]);
  const [connectedPlugins, setConnectedPlugins] = useState<string[]>([]);
  const [installedPluginsLoading, setInstalledPluginsLoading] = useState(true);
  const [pendingPluginActions, setPendingPluginActions] = useState<string[]>([]);
  const [selectedPlugin, setSelectedPlugin] = useState<PluginItem | null>(null);
  const [pluginMoreMenuOpen, setPluginMoreMenuOpen] = useState(false);
  const pluginMoreMenuRef = useRef<HTMLDivElement | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<DirectoryCategory | null>(null);
  const [categoryContentTab, setCategoryContentTab] = useState<"plugins" | "skills">("plugins");
  const [activePrimaryTab, setActivePrimaryTab] = useState<"plugins" | "skills">("plugins");
  const [showInstalledPlugins, setShowInstalledPlugins] = useState(false);
  const [showConnectedPlugins, setShowConnectedPlugins] = useState(false);
  const [installedSearch, setInstalledSearch] = useState("");
  const [connectedSearch, setConnectedSearch] = useState("");
  const [installedPluginsError, setInstalledPluginsError] = useState("");
  const [installedReloadKey, setInstalledReloadKey] = useState(0);
  const paginationControllerRef = useRef<AbortController | null>(null);
  const featuredCarouselRef = useRef<HTMLDivElement | null>(null);
  const featuredTrackRef = useRef<HTMLDivElement | null>(null);
  const recommendedCarouselRef = useRef<HTMLDivElement | null>(null);
  // Keep the intended destination while smooth scrolling is in progress. This
  // lets repeated arrow clicks queue another step instead of recalculating from
  // an intermediate scrollLeft value and appearing to do nothing.
  const featuredScrollTargetRef = useRef<number | null>(null);
  const featuredScrollResetTimerRef = useRef<number | null>(null);
  const recommendedScrollTargetRef = useRef<number | null>(null);
  const recommendedScrollResetTimerRef = useRef<number | null>(null);
  const [showAllFeatured, setShowAllFeatured] = useState(false);
  const [featuredCanScrollLeft, setFeaturedCanScrollLeft] = useState(false);
  const [featuredCanScrollRight, setFeaturedCanScrollRight] = useState(false);
  const [homeSearch, setHomeSearch] = useState("");
  const [categorySearch, setCategorySearch] = useState("");
  const [searchResults, setSearchResults] = useState<PluginItem[]>([]);
  const [categorySearchResults, setCategorySearchResults] = useState<PluginItem[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [, setSearchError] = useState("");
  const [customMenuOpen, setCustomMenuOpen] = useState(false);
  const [customEditor, setCustomEditor] = useState<"mcp" | "plugin" | null>(null);
  const [customMcpServers, setCustomMcpServers] = useState<CustomMcpServer[]>([]);
  const [categoryLoading, setCategoryLoading] = useState(false);
  const [categoryOpening, setCategoryOpening] = useState(false);
  const [mcpName, setMcpName] = useState("");
  const [mcpEndpoint, setMcpEndpoint] = useState("");
  const [mcpTransport, setMcpTransport] = useState<Transport>("streamable-http");
  const [customPluginName, setCustomPluginName] = useState("");
  const [customPluginDescription, setCustomPluginDescription] = useState("");
  const [customPluginCategory, setCustomPluginCategory] = useState<DirectoryCategory>("Other");
  const [customPluginWebsite, setCustomPluginWebsite] = useState("");
  const [customPluginLogo, setCustomPluginLogo] = useState("");
  const [notice, setNotice] = useState("");
  const [directoryError, setDirectoryError] = useState("");
  const [homeNextCursor, setHomeNextCursor] = useState<string | null>(null);
  const [searchNextCursor, setSearchNextCursor] = useState<string | null>(null);
  const [categoryNextCursor, setCategoryNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const pluginsRootRef = useRef<HTMLElement | null>(null);

  // Mirror Scessa's explicitly selected theme onto this component root.
  // Explicit app theme markers always win over color-scheme/background inference.
  useEffect(() => {
    const root = pluginsRootRef.current;
    if (!root) return;

    const themeAttributes = [
      "data-theme",
      "data-color-theme",
      "data-color-scheme",
      "data-mode",
      "data-bs-theme",
    ];
    const markerToTheme = (value: string | null): "dark" | "light" | null => {
      const normalized = value?.trim().toLowerCase();
      if (!normalized) return null;
      if (/^(dark|dark-mode|dark-theme)$/.test(normalized)) return "dark";
      if (/^(light|light-mode|light-theme)$/.test(normalized)) return "light";
      return null;
    };

    const colorIsDark = (color: string): boolean | null => {
      const match = color.match(/rgba?\(([^)]+)\)/i);
      if (!match) return null;
      const channels = match[1]
        .split(/[\s,\/]+/)
        .map((part) => Number.parseFloat(part))
        .filter(Number.isFinite);
      if (channels.length < 3) return null;
      const alpha = channels.length >= 4 ? channels[3] : 1;
      if (alpha < 0.55) return null;
      const [red, green, blue] = channels;
      const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
      return luminance < 145;
    };

    const getAncestors = (): HTMLElement[] => {
      const elements: HTMLElement[] = [];
      for (let element = root.parentElement; element; element = element.parentElement) {
        elements.push(element);
      }
      return elements;
    };

    const detectTheme = (): "dark" | "light" => {
      const ancestors = getAncestors();

      // First pass: explicit data attributes at any app-shell level.
      for (const element of ancestors) {
        for (const attribute of themeAttributes) {
          const marker = markerToTheme(element.getAttribute(attribute));
          if (marker) return marker;
        }
      }

      // Second pass: explicit theme classes, without being overridden by a
      // nearer generic color-scheme declaration on a nested content wrapper.
      for (const element of ancestors) {
        const tokens = Array.from(element.classList).map((token) => token.toLowerCase());
        if (tokens.some((token) => /^(dark|dark-mode|dark-theme|theme-dark|darkmode)$/.test(token))) return "dark";
        if (tokens.some((token) => /^(light|light-mode|light-theme|theme-light|lightmode)$/.test(token))) return "light";
      }

      // color-scheme is only a fallback. Ignore values that advertise both
      // schemes, because those do not tell us which theme Scessa selected.
      for (const element of ancestors) {
        const scheme = window.getComputedStyle(element).colorScheme.trim().toLowerCase();
        if (scheme === "dark") return "dark";
        if (scheme === "light") return "light";
      }

      // Last resort for app shells that expose no theme marker at all.
      for (const element of ancestors) {
        const isDark = colorIsDark(window.getComputedStyle(element).backgroundColor);
        if (isDark !== null) return isDark ? "dark" : "light";
      }

      return "light";
    };

    const syncTheme = () => {
      const nextTheme = detectTheme();
      if (root.dataset.theme !== nextTheme) root.dataset.theme = nextTheme;
    };

    syncTheme();

    // Observe only the app-shell ancestors that can declare the selected
    // theme; avoid a document-wide subtree observer on a busy React page.
    const observedAncestors = getAncestors();
    const observer = new MutationObserver(syncTheme);
    for (const element of observedAncestors) {
      observer.observe(element, {
        attributes: true,
        attributeFilter: ["class", "style", ...themeAttributes],
      });
    }
    window.addEventListener("resize", syncTheme);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", syncTheme);
    };
  }, []);

  useEffect(() => {
    if (!pluginMoreMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!pluginMoreMenuRef.current?.contains(event.target as Node)) setPluginMoreMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPluginMoreMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [pluginMoreMenuOpen]);

  const copySelectedPluginId = async () => {
    if (!selectedPlugin) return;
    try {
      await navigator.clipboard.writeText(selectedPlugin.id);
      setNotice("Plugin ID copied.");
    } catch {
      setNotice("Clipboard access is unavailable in this browser.");
    }
    setPluginMoreMenuOpen(false);
  };

  const updateFeaturedCarouselState = useCallback(() => {
    const container = featuredCarouselRef.current;
    if (!container) {
      setFeaturedCanScrollLeft(false);
      setFeaturedCanScrollRight(false);
      return;
    }

    const maxScrollLeft = Math.max(0, container.scrollWidth - container.clientWidth);
    const requestedScrollLeft = featuredScrollTargetRef.current;
    const measuredScrollLeft = requestedScrollLeft ?? container.scrollLeft;
    const currentScrollLeft = Math.max(0, Math.min(measuredScrollLeft, maxScrollLeft));

    // Keep the queued destination valid if a responsive resize changes the
    // carousel's scrollable width while an animation is running.
    if (requestedScrollLeft !== null) {
      featuredScrollTargetRef.current = currentScrollLeft;
    }

    setFeaturedCanScrollLeft((current) => {
      const next = currentScrollLeft > 2;
      return current === next ? current : next;
    });
    setFeaturedCanScrollRight((current) => {
      const next = maxScrollLeft - currentScrollLeft > 2;
      return current === next ? current : next;
    });
  }, []);

  const finishFeaturedScroll = useCallback(() => {
    if (featuredScrollResetTimerRef.current !== null) {
      window.clearTimeout(featuredScrollResetTimerRef.current);
      featuredScrollResetTimerRef.current = null;
    }
    featuredScrollTargetRef.current = null;
    updateFeaturedCarouselState();
  }, [updateFeaturedCarouselState]);

  const handleFeaturedCarouselScroll = useCallback(() => {
    updateFeaturedCarouselState();
    if (featuredScrollResetTimerRef.current !== null) {
      window.clearTimeout(featuredScrollResetTimerRef.current);
    }
    // scrollend is supported in current browsers; this short debounce is a
    // fallback so queued destinations are also cleared in older browsers.
    featuredScrollResetTimerRef.current = window.setTimeout(() => {
      featuredScrollTargetRef.current = null;
      featuredScrollResetTimerRef.current = null;
      updateFeaturedCarouselState();
    }, 180);
  }, [updateFeaturedCarouselState]);

  const interruptFeaturedScroll = useCallback(() => {
    if (featuredScrollResetTimerRef.current !== null) {
      window.clearTimeout(featuredScrollResetTimerRef.current);
      featuredScrollResetTimerRef.current = null;
    }
    // Manual wheel/drag/touch input takes precedence over the queued arrow
    // destination and resumes from the browser's actual position.
    featuredScrollTargetRef.current = null;
  }, []);

  const scrollFeaturedCarousel = (direction: -1 | 1) => {
    const container = featuredCarouselRef.current;
    const track = featuredTrackRef.current;
    if (!container || !track) return;

    const firstCard = track.querySelector<HTMLElement>(".plugins-carousel-card");
    const computedTrack = window.getComputedStyle(track);
    const gap = Number.parseFloat(computedTrack.columnGap || computedTrack.gap || "12") || 12;
    const step = (firstCard?.getBoundingClientRect().width ?? container.clientWidth * 0.8) + gap;
    const maxScrollLeft = Math.max(0, container.scrollWidth - container.clientWidth);
    const baseScrollLeft = Math.max(0, Math.min(featuredScrollTargetRef.current ?? container.scrollLeft, maxScrollLeft));
    const targetScrollLeft = Math.max(0, Math.min(maxScrollLeft, baseScrollLeft + direction * step));

    if (Math.abs(targetScrollLeft - baseScrollLeft) <= 2) {
      featuredScrollTargetRef.current = targetScrollLeft;
      updateFeaturedCarouselState();
      return;
    }

    featuredScrollTargetRef.current = targetScrollLeft;
    container.scrollTo({ left: targetScrollLeft, behavior: "smooth" });
    updateFeaturedCarouselState();
  };

  useEffect(() => {
    const container = featuredCarouselRef.current;
    const track = featuredTrackRef.current;

    // The carousel is conditionally mounted. Re-run this effect when switching
    // between Home, Installed and Connected views so listeners are always
    // attached to the currently mounted element.
    if (!container) {
      featuredScrollTargetRef.current = null;
      setFeaturedCanScrollLeft(false);
      setFeaturedCanScrollRight(false);
      return;
    }

    featuredScrollTargetRef.current = null;
    updateFeaturedCarouselState();
    container.addEventListener("scroll", handleFeaturedCarouselScroll, { passive: true });
    container.addEventListener("scrollend", finishFeaturedScroll);
    container.addEventListener("wheel", interruptFeaturedScroll, { passive: true });
    container.addEventListener("pointerdown", interruptFeaturedScroll, { passive: true });
    container.addEventListener("touchstart", interruptFeaturedScroll, { passive: true });
    window.addEventListener("resize", updateFeaturedCarouselState);

    const observer = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(updateFeaturedCarouselState)
      : null;
    observer?.observe(container);
    if (track) observer?.observe(track);

    let secondFrame = 0;
    const firstFrame = window.requestAnimationFrame(() => {
      updateFeaturedCarouselState();
      secondFrame = window.requestAnimationFrame(updateFeaturedCarouselState);
    });

    return () => {
      container.removeEventListener("scroll", handleFeaturedCarouselScroll);
      container.removeEventListener("scrollend", finishFeaturedScroll);
      container.removeEventListener("wheel", interruptFeaturedScroll);
      container.removeEventListener("pointerdown", interruptFeaturedScroll);
      container.removeEventListener("touchstart", interruptFeaturedScroll);
      window.removeEventListener("resize", updateFeaturedCarouselState);
      observer?.disconnect();
      window.cancelAnimationFrame(firstFrame);
      if (secondFrame) window.cancelAnimationFrame(secondFrame);
      if (featuredScrollResetTimerRef.current !== null) {
        window.clearTimeout(featuredScrollResetTimerRef.current);
        featuredScrollResetTimerRef.current = null;
      }
      featuredScrollTargetRef.current = null;
    };
  }, [
    updateFeaturedCarouselState,
    handleFeaturedCarouselScroll,
    finishFeaturedScroll,
    interruptFeaturedScroll,
    initialLoading,
    homeSearch,
    selectedCategory,
    selectedPlugin,
    showInstalledPlugins,
    showConnectedPlugins,
    showAllFeatured,
  ]);

  const scrollRecommendedCarousel = (direction: -1 | 1) => {
    const container = recommendedCarouselRef.current;
    if (!container) return;
    const maxScrollLeft = Math.max(0, container.scrollWidth - container.clientWidth);
    const baseScrollLeft = Math.max(
      0,
      Math.min(recommendedScrollTargetRef.current ?? container.scrollLeft, maxScrollLeft),
    );
    const step = Math.max(300, Math.round(container.clientWidth * 0.78));
    const targetScrollLeft = Math.max(0, Math.min(maxScrollLeft, baseScrollLeft + direction * step));
    recommendedScrollTargetRef.current = targetScrollLeft;
    container.scrollTo({ left: targetScrollLeft, behavior: "smooth" });
  };

  useEffect(() => {
    const container = recommendedCarouselRef.current;
    if (!container) {
      recommendedScrollTargetRef.current = null;
      return;
    }

    const finish = () => {
      if (recommendedScrollResetTimerRef.current !== null) {
        window.clearTimeout(recommendedScrollResetTimerRef.current);
        recommendedScrollResetTimerRef.current = null;
      }
      recommendedScrollTargetRef.current = null;
    };
    const onScroll = () => {
      if (recommendedScrollResetTimerRef.current !== null) {
        window.clearTimeout(recommendedScrollResetTimerRef.current);
      }
      recommendedScrollResetTimerRef.current = window.setTimeout(finish, 180);
    };
    const onManualInput = () => {
      finish();
    };

    container.addEventListener("scroll", onScroll, { passive: true });
    container.addEventListener("scrollend", finish);
    container.addEventListener("wheel", onManualInput, { passive: true });
    container.addEventListener("pointerdown", onManualInput, { passive: true });
    container.addEventListener("touchstart", onManualInput, { passive: true });

    return () => {
      container.removeEventListener("scroll", onScroll);
      container.removeEventListener("scrollend", finish);
      container.removeEventListener("wheel", onManualInput);
      container.removeEventListener("pointerdown", onManualInput);
      container.removeEventListener("touchstart", onManualInput);
      finish();
    };
  }, [
    initialLoading,
    homeSearch,
    selectedCategory,
    selectedPlugin,
    showInstalledPlugins,
    showConnectedPlugins,
    plugins,
  ]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const startedAt = Date.now();
    let hydrationTimer: number | undefined;
    try {
      const parsedCustom: unknown = JSON.parse(localStorage.getItem(CUSTOM_PLUGINS_KEY) || "[]");
      const restoredCustom = Array.isArray(parsedCustom) ? parsedCustom.map(normalizePlugin).filter((item): item is PluginItem => Boolean(item)) : [];
      const parsedMcp: unknown = JSON.parse(localStorage.getItem(MCP_SERVERS_KEY) || "[]");
      const restoredMcp: CustomMcpServer[] = Array.isArray(parsedMcp) ? parsedMcp.filter((entry): entry is CustomMcpServer => Boolean(entry && typeof entry === "object" && typeof (entry as CustomMcpServer).id === "string" && typeof (entry as CustomMcpServer).name === "string" && typeof (entry as CustomMcpServer).endpointUrl === "string")) : [];
      const restoredMcpPlugins: PluginItem[] = restoredMcp.map((server) => ({ id: server.id, name: server.name, description: `Custom MCP server · ${server.transport}`, category: "Other", integrationType: "mcp", endpointUrl: server.endpointUrl, transport: server.transport, domain: getHostname(server.endpointUrl), integrationStatus: "local-only" }));
      hydrationTimer = window.setTimeout(() => { if (!cancelled) { setCustomMcpServers(restoredMcp); setPlugins((current) => mergePlugins(current, [...restoredCustom, ...restoredMcpPlugins])); } }, 0);
    } catch { /* Browser storage is optional; keep the in-memory catalogue. */ }
    const loadCatalog = async () => {
      try {
        const response = await fetch(`${BACKEND_URL}/api/plugins/catalog?limit=${DIRECTORY_PAGE_SIZE}`, { method: "GET", cache: "no-store", signal: controller.signal });
        const payload = (await response.json()) as CatalogResponse;
        if (!response.ok || !payload.success || !Array.isArray(payload.plugins)) throw new Error(payload.error || "Live plugin catalogue is not configured.");
        const incoming = payload.plugins.map(normalizePlugin).filter((item): item is PluginItem => Boolean(item));
        if (!cancelled) {
          setPlugins((current) => mergePlugins(starterPlugins, current, incoming));
          setHomeNextCursor(typeof payload.nextCursor === "string" && payload.nextCursor.length > 0 ? payload.nextCursor : null);
          setDirectoryError("");
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        if (!cancelled) { setPlugins((current) => mergePlugins(starterPlugins, current)); setDirectoryError(error instanceof Error ? error.message : "Marketplace is not connected."); }
      } finally {
        const elapsed = Date.now() - startedAt;
        window.setTimeout(() => { if (!cancelled) setInitialLoading(false); }, Math.max(0, 650 - elapsed));
      }
    };
    void loadCatalog();
    return () => { cancelled = true; controller.abort(); if (hydrationTimer !== undefined) window.clearTimeout(hydrationTimer); };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setInstalledPluginsLoading(true);
    setInstalledPluginsError("");

    const loadInstalledPlugins = async () => {
      try {
        const payload = await backendRequest<InstalledPluginsResponse>("/api/plugins/installed");
        if (cancelled) return;
        if (!Array.isArray(payload.plugins)) {
          throw new Error("The installed plugins endpoint returned an invalid response.");
        }
        const installedRecords = payload.plugins.filter((plugin) => plugin.installed !== false);
        const ids = Array.from(new Set(installedRecords.map((plugin) => plugin.pluginId || plugin.id).filter((id): id is string => typeof id === "string" && id.trim().length > 0)));
        const connectedIds = Array.from(new Set(installedRecords.filter((plugin) => plugin.connected === true).map((plugin) => plugin.pluginId || plugin.id).filter((id): id is string => typeof id === "string" && id.trim().length > 0)));
        setAddedPlugins(ids);
        setConnectedPlugins(connectedIds);
        setInstalledPluginsError("");
      } catch (error) {
        if (!cancelled) {
          console.warn("Could not load installed plugins:", error);
          setInstalledPluginsError(error instanceof Error ? error.message : "Could not load your installed plugins.");
        }
      } finally {
        if (!cancelled) setInstalledPluginsLoading(false);
      }
    };

    void loadInstalledPlugins();
    return () => { cancelled = true; };
  }, [installedReloadKey]);

  useEffect(() => {
    if (!selectedCategory || initialLoading) return;
    let cancelled = false;
    const controller = new AbortController();
    const query = categorySearch.trim();
    const normalizedQuery = normalizeSearchText(query);
    setCategorySearchResults([]);
    setCategoryLoading(true);
    setCategoryNextCursor(null);

    // Keep one-character category queries local; wait for a stable two-character query before calling the API.
    if (normalizedQuery.length === 1) {
      setCategoryLoading(false);
      setCategoryOpening(false);
      return () => { cancelled = true; controller.abort(); };
    }

    const params = new URLSearchParams({
      limit: String(DIRECTORY_PAGE_SIZE),
      category: getApiCategoryForDirectoryCategory(selectedCategory),
    });
    if (query) params.set("search", query);
    const loadCategoryCatalog = async () => {
      try {
        const response = await fetch(`${BACKEND_URL}/api/plugins/catalog?${params.toString()}`, { cache: "no-store", signal: controller.signal });
        const payload = (await response.json()) as CatalogResponse;
        if (!response.ok || !payload.success || !Array.isArray(payload.plugins)) throw new Error(payload.error || "Could not load this category.");
        const incoming = payload.plugins.map(normalizePlugin).filter((item): item is PluginItem => Boolean(item));
        if (!cancelled) {
          setCategorySearchResults(incoming);
          setPlugins((current) => mergePlugins(current, incoming));
          setCategoryNextCursor(typeof payload.nextCursor === "string" && payload.nextCursor.length > 0 ? payload.nextCursor : null);
          setDirectoryError("");
        }
      } catch (error) {
        if (!controller.signal.aborted && !cancelled) {
          setDirectoryError(error instanceof Error ? error.message : "Could not load this category.");
        }
      } finally {
        if (!cancelled) {
          setCategoryLoading(false);
          setCategoryOpening(false);
        }
      }
    };

    const timer = window.setTimeout(() => { void loadCategoryCatalog(); }, query ? 320 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [selectedCategory, initialLoading, categorySearch]);

  useEffect(() => {
    const query = homeSearch.trim();
    const normalizedQuery = normalizeSearchText(query);
    if (initialLoading) return;

    if (normalizedQuery.length < 2) {
      setSearchResults([]);
      setSearchNextCursor(null);
      setSearchLoading(false);
      setSearchError("");
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setSearchResults([]);
    setSearchNextCursor(null);
    setSearchLoading(true);
    setSearchError("");

    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ limit: String(DIRECTORY_PAGE_SIZE), search: query });
        const response = await fetch(`${BACKEND_URL}/api/plugins/catalog?${params.toString()}`, {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = (await response.json()) as CatalogResponse;
        if (!response.ok || !payload.success || !Array.isArray(payload.plugins)) {
          throw new Error(payload.error || "Could not search the live plugin catalogue.");
        }

        const incoming = payload.plugins.map(normalizePlugin).filter((item): item is PluginItem => Boolean(item));
        if (!cancelled) {
          setSearchResults(incoming);
          setPlugins((current) => mergePlugins(current, incoming));
          setSearchNextCursor(typeof payload.nextCursor === "string" && payload.nextCursor.length > 0 ? payload.nextCursor : null);
          setSearchError("");
        }
      } catch (error) {
        if (!controller.signal.aborted && !cancelled) {
          setSearchError(error instanceof Error ? error.message : "Plugin search failed.");
        }
      } finally {
        if (!cancelled) setSearchLoading(false);
      }
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [homeSearch, initialLoading]);

  const loadMore = useCallback(async () => {
    const searchQuery = homeSearch.trim();
    const isHomeSearch = !selectedCategory && normalizeSearchText(searchQuery).length >= 2;
    const cursor = selectedCategory
      ? categoryNextCursor
      : isHomeSearch
        ? searchNextCursor
        : homeNextCursor;
    if (!cursor || loadingMore) return;

    paginationControllerRef.current?.abort();
    const controller = new AbortController();
    paginationControllerRef.current = controller;
    setLoadingMore(true);

    const params = new URLSearchParams({ limit: String(DIRECTORY_PAGE_SIZE), cursor });
    if (selectedCategory) params.set("category", getApiCategoryForDirectoryCategory(selectedCategory));
    const query = selectedCategory ? categorySearch : homeSearch;
    if (query.trim()) params.set("search", query.trim());

    try {
      const response = await fetch(`${BACKEND_URL}/api/plugins/catalog?${params.toString()}`, {
        method: "GET",
        cache: "no-store",
        signal: controller.signal,
      });
      const payload = (await response.json()) as CatalogResponse;
      if (!response.ok || !payload.success || !Array.isArray(payload.plugins)) {
        throw new Error(payload.error || "Unable to load more plugins.");
      }
      if (controller.signal.aborted) return;

      const incoming = payload.plugins
        .map(normalizePlugin)
        .filter((item): item is PluginItem => Boolean(item));
      const nextCursor = typeof payload.nextCursor === "string" && payload.nextCursor.length > 0
        ? payload.nextCursor
        : null;

      // A repeated opaque cursor would otherwise let the user request the same page forever.
      if (nextCursor && nextCursor === cursor) {
        if (selectedCategory) setCategoryNextCursor(null);
        else if (isHomeSearch) setSearchNextCursor(null);
        else setHomeNextCursor(null);
        throw new Error("The directory returned a repeated page cursor. Pagination has been stopped to prevent duplicate pages.");
      }

      setPlugins((current) => mergePlugins(current, incoming));
      if (selectedCategory) {
        setCategorySearchResults((current) => mergePlugins(current, incoming));
        setCategoryNextCursor(nextCursor);
      } else if (isHomeSearch) {
        setSearchResults((current) => mergePlugins(current, incoming));
        setSearchNextCursor(nextCursor);
      } else {
        setHomeNextCursor(nextCursor);
      }
      setDirectoryError("");
    } catch (error) {
      if (!controller.signal.aborted) {
        setDirectoryError(error instanceof Error ? error.message : "Unable to load more plugins.");
      }
    } finally {
      if (paginationControllerRef.current === controller) {
        paginationControllerRef.current = null;
        setLoadingMore(false);
      }
    }
  }, [homeNextCursor, searchNextCursor, categoryNextCursor, loadingMore, selectedCategory, categorySearch, homeSearch]);

  // Stop a page request if the user changes directory scope or search context.
  useEffect(() => {
    paginationControllerRef.current?.abort();
    paginationControllerRef.current = null;
    setLoadingMore(false);
  }, [selectedCategory, categorySearch, homeSearch]);

  useEffect(() => () => {
    paginationControllerRef.current?.abort();
  }, []);

  const openPlugin = (plugin: PluginItem) => {
    setPluginMoreMenuOpen(false);
    setSelectedPlugin(plugin);
    setNotice("");
  };

  const togglePlugin = async (plugin: PluginItem) => {
    const isAdded = addedPlugins.includes(plugin.id);
    if (pendingPluginActions.includes(plugin.id)) return;
    const localOnly = plugin.integrationType === "custom" || plugin.id.startsWith("custom-") || (plugin.integrationType === "mcp" && !plugin.source);
    if (localOnly && !isAdded) { setNotice("This custom integration must be registered with the backend before it can be installed."); return; }
    setPendingPluginActions((current) => [...current, plugin.id]);
    try {
      const result = await backendRequest<InstalledPluginUpdateResponse>(`/api/plugins/installed/${encodeURIComponent(plugin.id)}`, { method: "PUT", body: JSON.stringify({ installed: !isAdded }) });
      if (typeof result.installed !== "boolean") throw new Error("The backend returned an invalid installation status.");
      const installed = result.installed;
      setAddedPlugins((current) => installed ? (current.includes(plugin.id) ? current : [...current, plugin.id]) : current.filter((id) => id !== plugin.id));
      setConnectedPlugins((current) => {
        if (!installed || result.connected !== true) return current.filter((id) => id !== plugin.id);
        return current.includes(plugin.id) ? current : [...current, plugin.id];
      });
        onPluginAction?.(plugin.id, installed ? "add" : "remove");
      setNotice(`${plugin.name} successfully ${installed ? "installed" : "removed"}.`);
    } catch (error) { setNotice(error instanceof Error ? error.message : "Could not update this plugin."); }
    finally { setPendingPluginActions((current) => current.filter((id) => id !== plugin.id)); }
  };


  const featuredPlugins = useMemo(() => {
    const catalogue = new Map(mergePlugins(starterPlugins, plugins).map((plugin) => [plugin.id, plugin]));
    return FEATURED_PLUGIN_IDS
      .map((id) => catalogue.get(id))
      .filter((plugin): plugin is PluginItem => Boolean(plugin));
  }, [plugins]);
  const visibleFeaturedPlugins = useMemo(
    () => featuredPlugins.slice(0, FEATURED_INITIAL_COUNT),
    [featuredPlugins],
  );

  // Recommended integrations are ordered using platform-wide installation
  // counts. Per-user installed state is deliberately not used as a recommendation proxy.
  const recommendedPlugins = useMemo(() => {
    return mergePlugins(starterPlugins, plugins)
      .filter((plugin) => typeof plugin.globalInstallCount === "number" && plugin.globalInstallCount > 0)
      .sort((a, b) => (b.globalInstallCount ?? 0) - (a.globalInstallCount ?? 0))
      .slice(0, 8);
  }, [plugins]);

  const installedPluginItems = useMemo(() => {
    const catalogue = new Map(mergePlugins(starterPlugins, plugins).map((plugin) => [plugin.id, plugin]));
    return addedPlugins.map((pluginId) => catalogue.get(pluginId) ?? ({
      id: pluginId,
      name: formatPluginName(pluginId),
      description: "Installed in your Scessa account.",
      category: "Other" as const,
      integrationStatus: "installed",
      integrationType: pluginId.startsWith("mcp-") ? "mcp" as const : pluginId.startsWith("custom-") ? "custom" as const : "app" as const,
    }));
  }, [addedPlugins, plugins]);
  const normalizedInstalledSearch = normalizeSearchText(installedSearch);
  const filteredInstalledPlugins = useMemo(() => {
    if (!normalizedInstalledSearch) return installedPluginItems;
    return installedPluginItems.filter((plugin) => matchesPluginSearch(plugin, installedSearch));
  }, [installedPluginItems, normalizedInstalledSearch, installedSearch]);

  const connectedPluginItems = useMemo(() => {
    const catalogue = new Map(mergePlugins(starterPlugins, plugins).map((plugin) => [plugin.id, plugin]));
    return connectedPlugins.map((pluginId) => catalogue.get(pluginId) ?? ({
      id: pluginId,
      name: formatPluginName(pluginId),
      description: "Connected to your Scessa account.",
      category: "Other" as const,
      integrationStatus: "connected",
      integrationType: pluginId.startsWith("mcp-") ? "mcp" as const : pluginId.startsWith("custom-") ? "custom" as const : "app" as const,
    }));
  }, [connectedPlugins, plugins]);
  const normalizedConnectedSearch = normalizeSearchText(connectedSearch);
  const filteredConnectedPlugins = useMemo(() => {
    if (!normalizedConnectedSearch) return connectedPluginItems;
    return connectedPluginItems.filter((plugin) => matchesPluginSearch(plugin, connectedSearch));
  }, [connectedPluginItems, normalizedConnectedSearch, connectedSearch]);

  const normalizedHomeSearch = normalizeSearchText(homeSearch);
  const normalizedCategorySearch = normalizeSearchText(categorySearch);
  const activeHomeNextCursor = normalizedHomeSearch.length >= 2
    ? searchNextCursor
    : normalizedHomeSearch.length === 0 ? homeNextCursor : null;

  const unfilteredHomePlugins = useMemo(() => {
    if (!normalizedHomeSearch) return plugins;

    // Always search the complete starter catalogue as a local fallback. This keeps
    // seeded entries such as Google Calendar discoverable even if Firestore search
    // is temporarily unavailable or returns an incomplete page.
    const localCatalogue = mergePlugins(starterPlugins, plugins);
    const localMatches = localCatalogue.filter((plugin) => matchesPluginSearch(plugin, homeSearch));
    return mergePlugins(searchResults, localMatches);
  }, [plugins, searchResults, normalizedHomeSearch, homeSearch]);
  // Search and the full directory always show all matching/loaded plugins.
  // Integration-type, category and sorting controls are intentionally not shown.
  const homePlugins = unfilteredHomePlugins;

  const unfilteredCategoryPlugins = useMemo(() => {
    if (!selectedCategory) return [];
    const localMatches = plugins.filter((plugin) =>
      getDirectoryCategory(plugin) === selectedCategory && (!normalizedCategorySearch || matchesPluginSearch(plugin, categorySearch)),
    );
    const remoteMatches = categorySearchResults.filter((plugin) => getDirectoryCategory(plugin) === selectedCategory);
    return mergePlugins(remoteMatches, localMatches);
  }, [plugins, categorySearchResults, selectedCategory, normalizedCategorySearch, categorySearch]);
  // Category and full-directory views show their complete listings without
  // integration-type tabs, category filters, or sorting controls.
  const categoryPlugins = unfilteredCategoryPlugins;
  const openInstalledPlugins = () => {
    setSelectedCategory(null);
    setShowConnectedPlugins(false);
    setInstalledSearch("");
    setConnectedSearch("");
    setCustomMenuOpen(false);
    setNotice("");
    // Switch immediately using the already-loaded installed state. The
    // directory query is preserved and no new fetch is started by this click.
    setShowInstalledPlugins(true);
  };
  const openConnectedPlugins = () => {
    setSelectedCategory(null);
    setShowInstalledPlugins(false);
    setInstalledSearch("");
    setConnectedSearch("");
    setCustomMenuOpen(false);
    setNotice("");
    // Connected status is already part of the installed-record response.
    // No extra request is needed when this view is opened.
    setShowConnectedPlugins(true);
  };
  const openCategory = (category: DirectoryCategory) => {
    setCategoryOpening(true);
    setCategoryContentTab("plugins");
    setShowInstalledPlugins(false);
    setShowConnectedPlugins(false);
    setInstalledSearch("");
    setConnectedSearch("");
    setCategorySearch("");
    setCategoryLoading(true);
    setCategoryNextCursor(null);
    setDirectoryError("");
    setSelectedCategory(category);
  };
  const updateCategorySearch = (value: string) => {
    setCategorySearch(value);
    setCategorySearchResults([]);
    setCategoryLoading(true);
    setCategoryNextCursor(null);
    setDirectoryError("");
  };
  const updateHomeSearch = (value: string) => {
    setHomeSearch(value);
  };
  const backToCategories = () => {
    setCategoryOpening(false);
    setCategoryContentTab("plugins");
    setSelectedCategory(null);
    setShowInstalledPlugins(false);
    setShowConnectedPlugins(false);
    setInstalledSearch("");
    setConnectedSearch("");
    setCategorySearch("");
    setCategoryLoading(false);
    setCategoryNextCursor(null);
  };

  const saveMcpServer = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = mcpName.trim(); const endpoint = mcpEndpoint.trim();
    if (!name || !endpoint) return;
    let parsedUrl: URL;
    try { parsedUrl = new URL(endpoint); if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") throw new Error("Invalid protocol"); }
    catch { setNotice("Enter a valid MCP server URL beginning with http:// or https://."); return; }
    const id = `mcp-${makeSlug(name)}-${Date.now()}`;
    const server: CustomMcpServer = { id, name, endpointUrl: parsedUrl.toString(), transport: mcpTransport, createdAt: Date.now() };
    const nextServers = [server, ...customMcpServers];
    const plugin: PluginItem = { id, name, description: `Custom MCP server · ${mcpTransport}`, category: "Other", integrationType: "mcp", endpointUrl: parsedUrl.toString(), transport: mcpTransport, domain: parsedUrl.hostname, integrationStatus: "local-only" };
    setCustomMcpServers(nextServers); setPlugins((current) => mergePlugins(current, [plugin]));
    try { localStorage.setItem(MCP_SERVERS_KEY, JSON.stringify(nextServers)); } catch { setNotice("MCP server is available for this session, but browser storage was unavailable."); }
    setMcpName(""); setMcpEndpoint(""); setCustomEditor(null);
    setNotice(`${name} was saved as an MCP server configuration. It has not been connected to the Scessa backend yet.`);
  };
  const saveCustomPlugin = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = customPluginName.trim(); if (!name) return;
    const website = customPluginWebsite.trim(); const logo = customPluginLogo.trim();
    const validUrl = (value: string) => { if (!value) return true; try { const url = new URL(value); return url.protocol === "https:" || url.protocol === "http:"; } catch { return false; } };
    if (!validUrl(website) || !validUrl(logo)) { setNotice("Website and logo fields must contain valid http:// or https:// URLs."); return; }
    const id = `custom-${makeSlug(name)}-${Date.now()}`;
    const plugin: PluginItem = { id, name, description: customPluginDescription.trim() || "Custom plugin integration", category: customPluginCategory, homepageUrl: website || undefined, logoUrl: logo || undefined, domain: getHostname(website), integrationType: "custom", integrationStatus: "local-only" };
    const nextCustom = [plugin, ...plugins.filter((item) => item.integrationType === "custom" && item.id !== id)];
    setPlugins((current) => mergePlugins(current, [plugin]));
    try { localStorage.setItem(CUSTOM_PLUGINS_KEY, JSON.stringify(nextCustom)); } catch { setNotice("Custom plugin is available for this session, but browser storage was unavailable."); }
    setCustomPluginName(""); setCustomPluginDescription(""); setCustomPluginCategory("Other"); setCustomPluginWebsite(""); setCustomPluginLogo(""); setCustomEditor(null);
    setNotice(`${name} was added to your local plugin directory. Runtime and authorization still need backend setup.`);
  };

  const isSelectedInstalled = selectedPlugin ? addedPlugins.includes(selectedPlugin.id) : false;
  const isSelectedConnected = selectedPlugin ? connectedPlugins.includes(selectedPlugin.id) : false;

  return (
    <main ref={pluginsRootRef} data-theme="light" className="plugins-interface-root relative flex h-full min-h-0 w-full min-w-0 select-none flex-col overflow-hidden bg-[#f7f7f7] text-[#171717]">
      <style>{PLUGINS_INTERFACE_THEME_CSS}</style>
      <style jsx global>{`
        @media (max-width: 767px) {
          .plugins-interface-root, .plugins-interface-root * { scrollbar-width:none !important; -ms-overflow-style:none !important; }
          .plugins-interface-root *::-webkit-scrollbar { display:none !important; width:0 !important; height:0 !important; }
          .plugins-interface-root [role="menu"],
          .plugins-interface-root .plugin-detail-more-menu {
            box-sizing: border-box !important;
            width: max-content !important;
            min-width: min(184px, calc(100vw - 24px)) !important;
            max-width: calc(100vw - 24px) !important;
            height: max-content !important;
            max-height: min(66dvh, calc(100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom))) !important;
            overflow-x: hidden !important;
            overflow-y: auto !important;
            overscroll-behavior: contain !important;
          }
          .plugins-interface-root [role="dialog"],
          .plugins-interface-root .plugin-dialog-panel {
            box-sizing: border-box !important;
            max-width: calc(100vw - 24px) !important;
            max-height: calc(100dvh - 28px - env(safe-area-inset-top) - env(safe-area-inset-bottom)) !important;
            overflow-x: hidden !important;
            overflow-y: auto !important;
            overscroll-behavior: contain !important;
          }
          .plugins-interface-root [role="menu"] > button { flex:0 0 auto !important; min-height:42px !important; height:auto !important; white-space:normal !important; }
          .plugins-interface-root .plugin-dialog-overlay {
            position: fixed !important;
            inset: 0 !important;
            z-index: 500 !important;
            align-items: center !important;
            overflow-y: auto !important;
            padding: max(12px, env(safe-area-inset-top)) 12px max(12px, env(safe-area-inset-bottom)) !important;
          }
          .plugins-interface-root .plugin-dialog-panel {
            width: 100% !important;
            padding: 18px !important;
            border-radius: 20px !important;
          }
          .plugins-interface-root .plugin-detail-more-menu {
            position: fixed !important;
            left: 12px !important;
            right: 12px !important;
            top: auto !important;
            bottom: calc(12px + env(safe-area-inset-bottom)) !important;
            width: max-content !important;
            min-width: min(220px, calc(100vw - 24px)) !important;
            max-width: calc(100vw - 24px) !important;
            height: max-content !important;
            margin-inline: auto !important;
          }
        }
      `}</style>
      {selectedPlugin ? (
        <section
          className="plugins-detail-scroll flex min-h-0 flex-1 flex-col overflow-y-auto bg-[#f7f7f7] text-[#171717]"
          aria-label={`${selectedPlugin.name} plugin details`}
        >
          <header className="plugins-detail-toolbar sticky top-0 z-20 flex h-[58px] shrink-0 items-center border-b border-black/[0.07] bg-[#f7f7f7]/95 px-5 backdrop-blur-md sm:px-8">
            <div className="mx-auto flex w-full max-w-[920px] items-center">
              <button
                type="button"
                onClick={() => { setPluginMoreMenuOpen(false); setSelectedPlugin(null); }}
                className="inline-flex h-9 items-center gap-2 rounded-full px-3 text-[12px] font-medium text-neutral-600 transition-colors hover:bg-black/[0.05] hover:text-black"
              >
                <ChevronLeft />
                Back to plugins
              </button>
            </div>
          </header>

          <div className="plugin-detail-page mx-auto w-full max-w-[920px] flex-1 px-5 pb-16 pt-8 sm:px-8 sm:pt-10">
            {/* Top identity and install controls. */}
            <section className="plugin-detail-hero" aria-labelledby="plugin-detail-name">
              <div className="flex min-w-0 flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex min-w-0 items-start gap-4">
                  <PluginMark plugin={selectedPlugin} />
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-3">
                      {onOpenSidebar ? (
                        <button
                          type="button"
                          aria-label="Open navigation sidebar"
                          onClick={onOpenSidebar}
                          className="scessaai-mobile-sidebar-trigger h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[12px] border border-current/15 bg-transparent text-current"
                        >
                          {SIDEBAR_SVG}
                        </button>
                      ) : null}
                      <h1 id="plugin-detail-name" className="plugin-detail-name min-w-0 text-[27px] font-semibold tracking-[-0.045em] sm:text-[32px]">
                        {selectedPlugin.name}
                      </h1>
                    </div>
                    {selectedPlugin.publisherName && (
                      <p className="mt-1.5 text-[12px] text-neutral-500">By {selectedPlugin.publisherName}</p>
                    )}
                    {selectedPlugin.description && (
                      <p className="plugin-detail-summary mt-2 max-w-[650px] text-[13px] leading-6 text-neutral-600">
                        {selectedPlugin.description}
                      </p>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-neutral-500">
                      <span>{getDirectoryCategory(selectedPlugin)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{selectedPlugin.integrationType === "mcp" ? "MCP integration" : selectedPlugin.integrationType === "custom" ? "Custom integration" : "App integration"}</span>
                      {selectedPlugin.transport && <><span aria-hidden="true">·</span><span>{selectedPlugin.transport}</span></>}
                    </div>
                    {isSelectedConnected && (
                      <p className="plugin-detail-connected-label mt-2 inline-flex items-center gap-1.5 text-[11px] font-medium">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Connected
                      </p>
                    )}
                  </div>
                </div>

                <div className="plugin-detail-actions flex shrink-0 items-center gap-2 sm:pt-1">
                  {!installedPluginsLoading && isSelectedInstalled ? (
                    <>
                      <span className="plugin-detail-status-chip plugin-detail-status-installed" aria-label="Installation status: Installed">
                        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="mr-1.5 h-3.5 w-3.5"><path d="m4 10 4 4 8-8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
                        Installed
                      </span>
                      <button
                        type="button"
                        onClick={() => void togglePlugin(selectedPlugin)}
                        disabled={pendingPluginActions.includes(selectedPlugin.id)}
                        className="plugin-detail-remove-button inline-flex h-10 min-w-[92px] items-center justify-center rounded-full border px-4 text-[11px] font-semibold transition-colors disabled:cursor-wait disabled:opacity-50"
                      >
                        {pendingPluginActions.includes(selectedPlugin.id) ? "Removing…" : "Remove"}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void togglePlugin(selectedPlugin)}
                      disabled={installedPluginsLoading || pendingPluginActions.includes(selectedPlugin.id)}
                      className="plugin-detail-install-button inline-flex h-10 min-w-[124px] items-center justify-center rounded-full px-5 text-[11px] font-semibold transition-colors disabled:cursor-wait disabled:opacity-50"
                    >
                      {installedPluginsLoading ? "Checking…" : pendingPluginActions.includes(selectedPlugin.id) ? "Installing…" : "Install"}
                    </button>
                  )}

                  <div className="relative" ref={pluginMoreMenuRef}>
                    <button
                      type="button"
                      onClick={() => setPluginMoreMenuOpen((open) => !open)}
                      aria-label="More plugin options"
                      aria-haspopup="menu"
                      aria-expanded={pluginMoreMenuOpen}
                      className="plugin-detail-more-button inline-flex h-10 w-10 items-center justify-center rounded-full border transition-colors"
                    >
                      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="h-[18px] w-[18px]"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>
                    </button>
                    {pluginMoreMenuOpen && (
                      <div role="menu" aria-label="Plugin options" className="plugin-detail-more-menu absolute right-0 top-[calc(100%+8px)] z-40 w-[218px] rounded-[15px] border p-1.5">
                        <button type="button" role="menuitem" onClick={() => void copySelectedPluginId()} className="plugin-detail-menu-item flex w-full items-center justify-between rounded-[10px] px-3 py-2.5 text-left text-[11px]">
                          Copy plugin ID
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" className="h-4 w-4"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>
                        </button>
                        {selectedPlugin.homepageUrl && (
                          <a role="menuitem" href={selectedPlugin.homepageUrl} target="_blank" rel="noopener noreferrer" onClick={() => setPluginMoreMenuOpen(false)} className="plugin-detail-menu-item flex w-full items-center justify-between rounded-[10px] px-3 py-2.5 text-[11px]">
                            Open official website <ExternalLinkIcon />
                          </a>
                        )}
                        {selectedPlugin.sourceUrl && (
                          <a role="menuitem" href={selectedPlugin.sourceUrl} target="_blank" rel="noopener noreferrer" onClick={() => setPluginMoreMenuOpen(false)} className="plugin-detail-menu-item flex w-full items-center justify-between rounded-[10px] px-3 py-2.5 text-[11px]">
                            Open original listing <ExternalLinkIcon />
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {notice && (
                <p role="status" className="mt-4 text-[11px] leading-5 text-neutral-600">
                  {notice}
                  <button type="button" onClick={() => setNotice("")} className="ml-2 font-medium text-neutral-800 underline underline-offset-2">Dismiss</button>
                </p>
              )}
            </section>

            {/* Publisher screenshots / app preview. No synthetic app UI is shown when none is supplied. */}
            <section className="plugin-detail-section" aria-labelledby="plugin-preview-heading">
              <h2 id="plugin-preview-heading" className="plugin-detail-section-title">Preview</h2>
              <div className="plugin-detail-preview mt-3">
                {selectedPlugin.screenshots?.length ? (
                  <div className="plugin-detail-preview-track" aria-label={`${selectedPlugin.name} screenshots`}>
                    {selectedPlugin.screenshots.map((imageUrl, index) => (
                      <figure key={`${imageUrl}-${index}`} className="plugin-detail-preview-slide">
                        <img src={imageUrl} alt={`${selectedPlugin.name} app preview ${index + 1}`} loading="lazy" referrerPolicy="no-referrer" />
                      </figure>
                    ))}
                  </div>
                ) : (
                  <div className="plugin-detail-preview-empty">
                    <PluginMark plugin={selectedPlugin} />
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold">{selectedPlugin.name}</p>
                      <p className="mt-1 text-[11px] leading-5">Official app screenshots or preview media have not been provided by the publisher.</p>
                    </div>
                  </div>
                )}
              </div>
              <div className="plugin-detail-examples mt-5">
                <h3 className="plugin-detail-subheading">Example prompts</h3>
                {selectedPlugin.examplePrompts?.length ? (
                  <ul className="plugin-detail-prompt-list mt-2">
                    {selectedPlugin.examplePrompts.map((prompt, index) => <li key={`${index}-${prompt}`}>{prompt}</li>)}
                  </ul>
                ) : (
                  <p className="plugin-detail-muted mt-2 text-[11px] leading-5">Example prompts have not been provided by the publisher.</p>
                )}
              </div>
            </section>

            {/* About and use guidance. */}
            <section className="plugin-detail-section" aria-labelledby="plugin-about-heading">
              <h2 id="plugin-about-heading" className="plugin-detail-section-title">About this app</h2>
              <p className="plugin-detail-body mt-3 text-[12px] leading-7">
                {selectedPlugin.about || selectedPlugin.description || "The publisher has not supplied an extended app description."}
              </p>
              {selectedPlugin.uses?.length ? (
                <div className="mt-5">
                  <h3 className="plugin-detail-subheading">What you can use it for</h3>
                  <ul className="plugin-detail-bullet-list mt-2">{selectedPlugin.uses.map((use, index) => <li key={`${index}-${use}`}>{use}</li>)}</ul>
                </div>
              ) : null}
              {selectedPlugin.howToUse?.length ? (
                <div className="mt-5">
                  <h3 className="plugin-detail-subheading">How to use</h3>
                  <ol className="plugin-detail-bullet-list plugin-detail-ordered-list mt-2">{selectedPlugin.howToUse.map((step, index) => <li key={`${index}-${step}`}>{step}</li>)}</ol>
                </div>
              ) : (
                <p className="plugin-detail-muted mt-4 text-[11px] leading-5">Step-by-step usage guidance has not been provided by the publisher.</p>
              )}
            </section>

            {/* Apps included in this listing. */}
            <section className="plugin-detail-section" aria-labelledby="plugin-apps-heading">
              <h2 id="plugin-apps-heading" className="plugin-detail-section-title">Apps</h2>
              {selectedPlugin.apps?.length ? (
                <div className="plugin-detail-app-list mt-2">
                  {selectedPlugin.apps.map((app) => (
                    <div key={app.id} className="plugin-detail-app-row">
                      <div className="flex min-w-0 items-center gap-3">
                        {app.logoUrl ? <img src={app.logoUrl} alt={`${app.name} logo`} loading="lazy" referrerPolicy="no-referrer" className="plugin-detail-app-logo" /> : <span className="plugin-detail-app-logo-fallback" aria-hidden="true">{app.name.slice(0, 1).toUpperCase()}</span>}
                        <div className="min-w-0">
                          <p className="plugin-detail-app-name">{app.name}</p>
                          {app.description && <p className="plugin-detail-muted mt-1 text-[11px] leading-5">{app.description}</p>}
                        </div>
                      </div>
                      {app.websiteUrl && <a href={app.websiteUrl} target="_blank" rel="noopener noreferrer" aria-label={`Open ${app.name} website`} className="plugin-detail-inline-link"><ExternalLinkIcon /></a>}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="plugin-detail-muted mt-3 text-[11px] leading-5">No separate app entries have been supplied for this listing.</p>
              )}
            </section>

            {/* Publisher-provided information and verified links. */}
            <section className="plugin-detail-section" aria-labelledby="plugin-information-heading">
              <h2 id="plugin-information-heading" className="plugin-detail-section-title">Information</h2>
              <dl className="plugin-detail-info-list mt-2">
                <div className="plugin-detail-info-row">
                  <dt>Capabilities</dt>
                  <dd>{selectedPlugin.capabilities?.length ? selectedPlugin.capabilities.join(", ") : "Not provided by publisher"}</dd>
                </div>
                <div className="plugin-detail-info-row">
                  <dt>Developer</dt>
                  <dd>{selectedPlugin.publisherName || "Not provided"}</dd>
                </div>
                <div className="plugin-detail-info-row">
                  <dt>Categories</dt>
                  <dd>{selectedPlugin.categories?.length ? selectedPlugin.categories.join(", ") : getDirectoryCategory(selectedPlugin)}</dd>
                </div>
                <div className="plugin-detail-info-row">
                  <dt>Version</dt>
                  <dd>{selectedPlugin.version || "Not provided"}</dd>
                </div>
                <div className="plugin-detail-info-row">
                  <dt>Website</dt>
                  <dd>
                    {selectedPlugin.homepageUrl ? <a href={selectedPlugin.homepageUrl} target="_blank" rel="noopener noreferrer" className="plugin-detail-info-link">{getHostname(selectedPlugin.homepageUrl)} <ExternalLinkIcon /></a> : selectedPlugin.domain || "Not provided"}
                  </dd>
                </div>
                <div className="plugin-detail-info-row">
                  <dt>Privacy Policy</dt>
                  <dd>
                    {selectedPlugin.privacyPolicyUrl ? <a href={selectedPlugin.privacyPolicyUrl} target="_blank" rel="noopener noreferrer" className="plugin-detail-info-link">Open Privacy Policy <ExternalLinkIcon /></a> : "Not provided"}
                  </dd>
                </div>
                <div className="plugin-detail-info-row">
                  <dt>Terms of Service</dt>
                  <dd>
                    {selectedPlugin.termsOfServiceUrl ? <a href={selectedPlugin.termsOfServiceUrl} target="_blank" rel="noopener noreferrer" className="plugin-detail-info-link">Open Terms of Service <ExternalLinkIcon /></a> : "Not provided"}
                  </dd>
                </div>
              </dl>
            </section>

            {/* Permissions are shown only when declared by the catalogue; never inferred. */}
            <section className="plugin-detail-section" aria-labelledby="plugin-permissions-heading">
              <h2 id="plugin-permissions-heading" className="plugin-detail-section-title">Permissions and data access</h2>
              {selectedPlugin.permissions?.length ? (
                <ul className="plugin-detail-bullet-list mt-3">{selectedPlugin.permissions.map((permission, index) => <li key={`${index}-${permission}`}>{permission}</li>)}</ul>
              ) : (
                <p className="plugin-detail-muted mt-3 text-[11px] leading-5">The publisher has not provided permission or data-access details for this listing.</p>
              )}
            </section>

            {/* Scessa-specific disclosure. This is conditional guidance, not a claim that this listing is already connected. */}
            <section className="plugin-detail-disclosure" aria-labelledby="plugin-data-disclosure-heading">
              <h2 id="plugin-data-disclosure-heading" className="plugin-detail-section-title">Data sharing and privacy in Scessa</h2>
              <p className="plugin-detail-body mt-3 text-[11px] leading-6">
                When you connect {selectedPlugin.name} to Scessa, information from your conversations may be shared with the app when needed to carry out your requests. If Memory is enabled, relevant context may also be used according to your Memory and personalisation settings. The provider handles information it receives under its own Privacy Policy and Terms of Service, so review those documents before connecting. You can manage connected apps and disconnect them at any time in Scessa Settings. Connected apps may involve additional privacy and security risks. Review the permissions and provider policies before sharing information.
              </p>
              <p className="plugin-detail-muted mt-3 text-[10px] leading-5">
                Learn more about connected-app data handling in Scessa&apos;s privacy documentation when it becomes available.
              </p>
            </section>

            {selectedPlugin.integrationType === "mcp" && selectedPlugin.endpointUrl && (
              <section className="plugin-detail-section" aria-labelledby="plugin-mcp-endpoint-heading">
                <h2 id="plugin-mcp-endpoint-heading" className="plugin-detail-section-title">MCP endpoint</h2>
                <p className="plugin-detail-body mt-3 break-all text-[11px] leading-5">{selectedPlugin.endpointUrl}</p>
                {selectedPlugin.transport && <p className="plugin-detail-muted mt-2 text-[10px]">Transport: {selectedPlugin.transport}</p>}
              </section>
            )}
          </div>
        </section>
      ) : (
        <div className="plugins-workspace-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:thin] [scrollbar-color:#b8b8b8_transparent] [&::-webkit-scrollbar]:w-[6px] [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[#b8b8b8] [&::-webkit-scrollbar-thumb]:hover:bg-[#999999]">
          <div className="plugins-workspace-content mx-auto w-full max-w-[1120px] px-8 pb-12 pt-6 max-sm:px-4 max-sm:pb-10 max-sm:pt-5">
            <header className="plugins-page-header flex items-start justify-between gap-4 pb-2">
              <div className="flex min-w-0 items-start gap-3">
                {onOpenSidebar && !selectedCategory ? (
                  <button
                    type="button"
                    aria-label="Open navigation sidebar"
                    onClick={onOpenSidebar}
                    className="scessaai-mobile-sidebar-trigger mt-0.5 h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[12px] border border-current/15 bg-transparent text-current"
                  >
                    {SIDEBAR_SVG}
                  </button>
                ) : null}
                <div className="min-w-0">
                {selectedCategory ? (
                  <div className="flex min-h-10 min-w-0 items-center gap-3">
                    <button
                      type="button"
                      onClick={backToCategories}
                      aria-label="Back to all plugins"
                      title="Back to all plugins"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#e5e5e5] bg-white text-neutral-600 transition-colors hover:bg-neutral-50 hover:text-black active:scale-95"
                    >
                      <ChevronLeft />
                    </button>
                    <nav aria-label="Breadcrumb" className="min-w-0" data-category-domain={getCategoryDomain(selectedCategory)}>
                      <ol className="flex min-w-0 items-center gap-2 text-[13px] leading-5">
                        <li className="shrink-0">
                          <button
                            type="button"
                            onClick={backToCategories}
                            className="text-neutral-500 transition-colors hover:text-[#202020]"
                          >
                            Plugins
                          </button>
                        </li>
                        <li aria-hidden="true" className="shrink-0 text-neutral-400">
                          <ChevronRight />
                        </li>
                        <li aria-current="page" className="min-w-0 truncate font-semibold text-[#202020]">
                          {selectedCategory}
                        </li>
                      </ol>
                    </nav>
                  </div>
                ) : (
                  <>
                    <h1 className="plugins-page-title min-w-0 text-[27px] font-semibold tracking-[-0.045em] text-[#181818] max-sm:text-[24px]">
                      {activePrimaryTab === "skills" ? "Skills" : "Plugins"}
                    </h1>
                    <p className="plugins-page-subtitle mt-1.5 max-w-[620px] text-[15px] leading-6 text-neutral-500">
                      {activePrimaryTab === "skills"
                        ? "Discover reusable skills for focused workflows."
                        : "Discover and connect the apps and tools you use with Scessa."}
                    </p>
                  </>
                )}
                </div>
              </div>

              <div className="plugins-page-actions flex shrink-0 items-center gap-2 pt-0.5">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setCustomMenuOpen((open) => !open)}
                    aria-expanded={customMenuOpen}
                    aria-label="Add integration"
                    className="inline-flex h-10 items-center gap-2 rounded-full border border-[#e5e5e5] bg-white px-4 text-[12px] font-medium text-[#242424] transition-colors hover:bg-neutral-50 active:scale-[0.98]"
                  >
                    <PlusIcon />
                    <span>Add</span>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                      <path d="m7 10 5 5 5-5" />
                    </svg>
                  </button>

                  {customMenuOpen && (
                    <div className="plugins-add-menu absolute right-0 top-[calc(100%+9px)] z-40 w-[246px] rounded-[18px] border border-black/[0.08] bg-white p-2 shadow-[0_14px_38px_rgba(0,0,0,0.13)]">
                      <button
                        type="button"
                        onClick={() => { setCustomMenuOpen(false); setCustomEditor("mcp"); setNotice(""); }}
                        className="flex w-full items-center gap-3 rounded-[12px] px-3 py-3 text-left transition-colors hover:bg-neutral-50"
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-[#f2f2f2] text-[#303030]"><PlusIcon /></span>
                        <span className="min-w-0"><span className="block text-[12px] font-semibold text-[#202020]">Custom MCP Server</span><span className="mt-1 block text-[10px] text-neutral-500">Add an MCP endpoint</span></span>
                      </button>
                      <button
                        type="button"
                        onClick={() => { setCustomMenuOpen(false); setCustomEditor("plugin"); setNotice(""); }}
                        className="flex w-full items-center gap-3 rounded-[12px] px-3 py-3 text-left transition-colors hover:bg-neutral-50"
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-[#f2f2f2] text-[#303030]"><PlusIcon /></span>
                        <span className="min-w-0"><span className="block text-[12px] font-semibold text-[#202020]">Create Custom Plugin</span><span className="mt-1 block text-[10px] text-neutral-500">Add your own app entry</span></span>
                      </button>
                    </div>
                  )}
                </div>

              </div>
            </header>

            {selectedCategory && (
              <section
                className="plugins-category-intro mb-1 mt-7"
                aria-labelledby="plugins-category-title"
                data-category-domain={getCategoryDomain(selectedCategory)}
              >
                <div className="flex min-w-0 items-start gap-3">
                  {onOpenSidebar ? (
                    <button
                      type="button"
                      aria-label="Open navigation sidebar"
                      onClick={onOpenSidebar}
                      className="scessaai-mobile-sidebar-trigger mt-0.5 h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[12px] border border-current/15 bg-transparent text-current"
                    >
                      {SIDEBAR_SVG}
                    </button>
                  ) : null}
                  <div className="min-w-0">
                    <h1 id="plugins-category-title" className="plugins-page-title text-[27px] font-semibold tracking-[-0.045em] text-[#181818] max-sm:text-[24px]">
                      {selectedCategory}
                    </h1>
                    <p className="plugins-page-subtitle mt-1.5 max-w-[760px] text-[15px] leading-6 text-neutral-500">
                      {categoryDescriptions[selectedCategory]}
                    </p>
                  </div>
                </div>
              </section>
            )}

            {!selectedCategory && (
              <div className="plugins-search-sticky sticky top-0 z-30 -mx-8 mt-4 bg-[#f7f7f7]/90 px-8 pb-4 pt-2 backdrop-blur-xl max-sm:-mx-4 max-sm:px-4">
                <div className="plugins-search-field flex h-[52px] w-full items-center gap-2 rounded-full border border-[#e5e5e5] bg-white px-3 pl-4 shadow-[0_2px_10px_rgba(0,0,0,0.025)] transition-all duration-200 focus-within:border-black/25 focus-within:shadow-[0_0_0_3px_rgba(0,0,0,0.025)]">
                  <span className="shrink-0 text-neutral-400"><SearchIcon /></span>
                  <input
                    type="text"
                    value={activePrimaryTab === "skills" ? "" : showConnectedPlugins ? connectedSearch : showInstalledPlugins ? installedSearch : homeSearch}
                    onChange={(event) => {
                      if (activePrimaryTab === "skills") return;
                      if (showConnectedPlugins) setConnectedSearch(event.target.value);
                      else if (showInstalledPlugins) setInstalledSearch(event.target.value);
                      else updateHomeSearch(event.target.value);
                    }}
                    placeholder={activePrimaryTab === "skills" ? "Skills search coming soon" : showConnectedPlugins ? "Search connected plugins" : showInstalledPlugins ? "Search installed plugins" : "Search apps and plugins"}
                    aria-label={activePrimaryTab === "skills" ? "Skills search unavailable" : showConnectedPlugins ? "Search connected plugins" : showInstalledPlugins ? "Search installed plugins" : "Search apps and plugins"}
                    autoComplete="off"
                    disabled={activePrimaryTab === "skills"}
                    className="select-text h-full min-w-0 flex-1 appearance-none bg-transparent px-1 text-[13px] outline-none placeholder:text-neutral-400 disabled:cursor-not-allowed"
                  />
                  {activePrimaryTab === "plugins" && (showConnectedPlugins ? connectedSearch : showInstalledPlugins ? installedSearch : homeSearch) && (
                    <button type="button" onClick={() => showConnectedPlugins ? setConnectedSearch("") : showInstalledPlugins ? setInstalledSearch("") : updateHomeSearch("")} aria-label="Clear search" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-neutral-400 hover:bg-black/[0.05]">
                      <CloseIcon />
                    </button>
                  )}
                </div>

                <nav className="plugins-directory-tabs mt-3 flex min-w-0 items-center" aria-label="Plugin directory navigation">
                  <div className="plugins-nav-shell" role="group" aria-label="Plugin sections and views">
                    <div className="plugins-nav-group plugins-nav-group-primary" role="group" aria-label="Content type">
                      <span
                        aria-hidden="true"
                        className={`plugins-nav-slider ${activePrimaryTab === "skills" ? "is-second" : ""}`}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setActivePrimaryTab("plugins");
                          setSelectedCategory(null);
                          setShowConnectedPlugins(false);
                          setCustomMenuOpen(false);
                        }}
                        aria-pressed={activePrimaryTab === "plugins"}
                        className={`plugins-nav-pill ${activePrimaryTab === "plugins" ? "is-active" : ""}`}
                      >
                        Plugins
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActivePrimaryTab("skills");
                          setSelectedCategory(null);
                          setShowConnectedPlugins(false);
                          setCustomMenuOpen(false);
                        }}
                        aria-pressed={activePrimaryTab === "skills"}
                        className={`plugins-nav-pill ${activePrimaryTab === "skills" ? "is-active" : ""}`}
                      >
                        Skills
                      </button>
                    </div>

                    <div className="plugins-nav-group plugins-nav-group-secondary" role="group" aria-label="Plugin view">
                      <span
                        aria-hidden="true"
                        className={`plugins-nav-slider ${showInstalledPlugins ? "is-second" : ""}`}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setShowInstalledPlugins(false);
                          setShowConnectedPlugins(false);
                          setSelectedCategory(null);
                          setInstalledSearch("");
                          setConnectedSearch("");
                          setCustomMenuOpen(false);
                        }}
                        aria-pressed={!showInstalledPlugins && !showConnectedPlugins}
                        className={`plugins-nav-pill ${!showInstalledPlugins && !showConnectedPlugins ? "is-active" : ""}`}
                      >
                        Discover
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          openInstalledPlugins();
                        }}
                        aria-pressed={showInstalledPlugins}
                        className={`plugins-nav-pill ${showInstalledPlugins ? "is-active" : ""}`}
                      >
                        Installed
                      </button>
                    </div>
                  </div>
                </nav>

                <div aria-hidden="true" className="plugins-search-fade pointer-events-none absolute inset-x-0 top-full h-6 bg-gradient-to-b from-[#f7f7f7]/80 via-[#f7f7f7]/45 to-transparent" />
              </div>
            )}

            {activePrimaryTab === "skills" ? (
              <section className="plugins-skills-placeholder plugins-view-transition mt-8 flex min-h-[210px] flex-col items-center justify-center rounded-[20px] border border-dashed border-[#dedede] bg-white/60 px-6 text-center" aria-label={showInstalledPlugins ? "Installed skills" : "Skills directory"}>
                <h2 className="text-[16px] font-semibold tracking-[-0.02em] text-[#202020]">{showInstalledPlugins ? "No installed skills yet" : "Skills are coming soon"}</h2>
                <p className="mt-2 max-w-[420px] text-[12px] leading-5 text-neutral-500">{showInstalledPlugins ? "Skills you install will appear here." : "The Skills directory will appear here. You can switch to Plugins to explore available integrations."}</p>
                <button
                  type="button"
                  onClick={() => { setActivePrimaryTab("plugins"); setShowInstalledPlugins(false); backToCategories(); }}
                  className="mt-4 inline-flex h-9 items-center justify-center rounded-full bg-[#171717] px-4 text-[11px] font-semibold text-white transition-colors hover:bg-neutral-800"
                >
                  Browse plugins
                </button>
              </section>
            ) : initialLoading && !showInstalledPlugins && !showConnectedPlugins ? <PluginsSkeleton categoryView={Boolean(selectedCategory)}/> : <>
            {showConnectedPlugins ? <div className="plugins-view-transition" data-view="connected">
              {installedPluginsLoading ? (
                <div className="mt-5 plugins-plugin-grid grid grid-cols-1 gap-3 lg:grid-cols-2" aria-label="Loading connected plugins" role="status">
                  {[0, 1, 2, 3].map((item) => <PluginSkeletonRow key={item} />)}
                </div>
              ) : installedPluginsError ? (
                <div className="mt-6 flex flex-col items-center justify-center gap-3 py-8 text-center">
                  <p className="text-[12px] text-neutral-500">{installedPluginsError}</p>
                  <button type="button" onClick={() => setInstalledReloadKey((current) => current + 1)} className="inline-flex h-9 items-center justify-center rounded-full bg-[#171717] px-4 text-[11px] font-semibold text-white transition-colors hover:bg-neutral-800">Try again</button>
                </div>
              ) : filteredConnectedPlugins.length > 0 ? (
                <div className="mt-5 plugins-plugin-grid grid grid-cols-1 gap-3 lg:grid-cols-2">
                  {filteredConnectedPlugins.map((plugin) => (
                    <PluginRow
                      key={plugin.id}
                      plugin={plugin}
                      added={true}
                      connected={true}
                      showInstalledStatus={true}
                      hideToggle={true}
                      pending={false}
                      onOpen={() => openPlugin(plugin)}
                      onToggle={() => undefined}
                    />
                  ))}
                </div>
              ) : (
                <div className="flex min-h-[150px] items-center justify-center px-6 text-center">
                  <p className="text-[14px] font-medium tracking-[-0.01em] text-neutral-500">{normalizedConnectedSearch ? "No plugin found" : "No connected plugins yet"}</p>
                </div>
              )}
            </div> : showInstalledPlugins ? <div className="plugins-view-transition" data-view="installed">
              {installedPluginsLoading ? (
                <div className="mt-5 plugins-plugin-grid grid grid-cols-1 gap-3 lg:grid-cols-2" aria-label="Loading installed plugins" role="status">
                  {[0, 1, 2, 3].map((item) => <PluginSkeletonRow key={item} />)}
                </div>
              ) : installedPluginsError ? (
                <div className="mt-6 flex flex-col items-center justify-center gap-3 py-8 text-center">
                  <p className="text-[12px] text-neutral-500">{installedPluginsError}</p>
                  <button type="button" onClick={() => setInstalledReloadKey((current) => current + 1)} className="inline-flex h-9 items-center justify-center rounded-full bg-[#171717] px-4 text-[11px] font-semibold text-white transition-colors hover:bg-neutral-800">Try again</button>
                </div>
              ) : filteredInstalledPlugins.length > 0 ? (
                <div className="mt-5 plugins-plugin-grid grid grid-cols-1 gap-3 lg:grid-cols-2">
                  {filteredInstalledPlugins.map((plugin) => (
                    <PluginRow
                      key={plugin.id}
                      plugin={plugin}
                      added={true}
                      pending={pendingPluginActions.includes(plugin.id)}
                      onOpen={() => openPlugin(plugin)}
                      onToggle={() => togglePlugin(plugin)}
                    />
                  ))}
                </div>
              ) : (
                <div className="flex min-h-[150px] items-center justify-center px-6 text-center">
                  <p className="text-[14px] font-medium tracking-[-0.01em] text-neutral-500">{normalizedInstalledSearch ? "No plugin found" : "No plugin yet"}</p>
                </div>
              )}
            </div> : selectedCategory ? <>
              <div className="plugins-search-sticky sticky top-0 z-30 -mx-8 mt-5 bg-[#f7f7f7]/90 px-8 pb-4 pt-3 backdrop-blur-xl max-sm:-mx-4 max-sm:px-4">
                <div className="plugins-search-field flex h-[52px] w-full items-center gap-2 rounded-full border border-[#e5e5e5] bg-white px-4 shadow-[0_2px_10px_rgba(0,0,0,0.025)] transition-all duration-200 focus-within:border-black/25 focus-within:shadow-[0_0_0_3px_rgba(0,0,0,0.025)]">
                  <span className="shrink-0 text-neutral-400"><SearchIcon /></span>
                  <input
                    type="text"
                    value={categorySearch}
                    onChange={(event) => updateCategorySearch(event.target.value)}
                    placeholder={categoryContentTab === "skills" ? `${selectedCategory} skills search coming soon` : `Search ${selectedCategory} plugins`}
                    aria-label={categoryContentTab === "skills" ? `${selectedCategory} skills search unavailable` : `Search ${selectedCategory} plugins`}
                    autoComplete="off"
                    disabled={categoryContentTab === "skills"}
                    className="select-text h-full min-w-0 flex-1 appearance-none bg-transparent px-1 text-[13px] outline-none placeholder:text-neutral-400 disabled:cursor-not-allowed"
                  />
                  {categorySearch && categoryContentTab === "plugins" && <button type="button" onClick={() => updateCategorySearch("")} aria-label="Clear search" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-neutral-400 hover:bg-black/[0.05]"><CloseIcon /></button>}
                </div>
                <nav className="plugins-directory-tabs mt-3 flex min-w-0 items-center" aria-label={`${selectedCategory} content type`}>
                  <div className="plugins-nav-shell" role="group" aria-label={`${selectedCategory} Plugins and Skills`}>
                    <div className="plugins-nav-group plugins-nav-group-primary" role="group" aria-label="Category content">
                      <span aria-hidden="true" className={`plugins-nav-slider ${categoryContentTab === "skills" ? "is-second" : ""}`} />
                      <button type="button" onClick={() => setCategoryContentTab("plugins")} aria-pressed={categoryContentTab === "plugins"} className={`plugins-nav-pill ${categoryContentTab === "plugins" ? "is-active" : ""}`}>Plugins</button>
                      <button type="button" onClick={() => setCategoryContentTab("skills")} aria-pressed={categoryContentTab === "skills"} className={`plugins-nav-pill ${categoryContentTab === "skills" ? "is-active" : ""}`}>Skills</button>
                    </div>
                  </div>
                </nav>
                <div aria-hidden="true" className="plugins-search-fade pointer-events-none absolute inset-x-0 top-full h-6 bg-gradient-to-b from-[#f7f7f7]/80 via-[#f7f7f7]/45 to-transparent" />
              </div>
              <section className="plugins-category-content" data-category-domain={getCategoryDomain(selectedCategory)} aria-label={`${selectedCategory} ${categoryContentTab}`}>
                {categoryContentTab === "skills" ? (
                  <div className="plugins-skills-placeholder plugins-view-transition mt-6 flex min-h-[190px] flex-col items-center justify-center rounded-[18px] border border-dashed border-[#dedede] bg-white/60 px-6 text-center">
                    <h2 className="text-[16px] font-semibold tracking-[-0.02em] text-[#202020]">{selectedCategory} skills are coming soon</h2>
                    <p className="mt-2 max-w-[440px] text-[13px] leading-6 text-neutral-500">Skills for this category will appear here when they are available in the Scessa Skills directory.</p>
                  </div>
                ) : (
                  <>
                    {!normalizedCategorySearch && (
                      <div className="mb-3 mt-8 flex items-center justify-between gap-3"><h2 className="text-[18px] font-semibold">All {selectedCategory} apps &amp; plugins</h2><span className="text-[10px] text-neutral-400">{categoryLoading ? "Loading catalogue…" : `${categoryPlugins.length} shown`}</span></div>
                    )}
                    {categoryOpening || (categoryLoading && categoryPlugins.length === 0) ? (
                      <ArcSpinner label={`Loading ${selectedCategory} directory…`} />
                    ) : categoryPlugins.length ? (
                      <div className="plugins-plugin-grid grid grid-cols-1 gap-3 lg:grid-cols-2">
                        {categoryPlugins.map((plugin) => (
                          <PluginRow key={plugin.id} plugin={plugin} added={addedPlugins.includes(plugin.id)} hideToggle={true} pending={false} onOpen={() => openPlugin(plugin)} onToggle={() => undefined} />
                        ))}
                      </div>
                    ) : !categoryLoading && !categoryNextCursor ? (
                      <div className="flex min-h-[140px] items-center justify-center px-6 text-center">
                        <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-[#202020]">Plugin not found</h2>
                      </div>
                    ) : null}
                    {categoryLoading && categoryPlugins.length > 0 && !normalizedCategorySearch && (
                      <p className="mt-3 text-center text-[10px] text-neutral-400">Updating directory…</p>
                    )}
                    {categoryNextCursor ? (
                      <div className="mt-5 flex justify-center">
                        <button type="button" onClick={loadMore} disabled={loadingMore} className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-[#e4e4e4] bg-white px-5 text-[11px] font-medium hover:bg-neutral-50 disabled:opacity-50">
                          {loadingMore ? "Loading…" : "Load more plugins"}
                        </button>
                      </div>
                    ) : !normalizedCategorySearch && !categoryLoading && categoryPlugins.length > 0 ? (
                      <p className="mt-5 text-center text-[10px] text-neutral-400">You&apos;ve reached the end of this category.</p>
                    ) : null}
                  </>
                )}
              </section>
            </> : Boolean(normalizedHomeSearch) ? <>
              {searchLoading && homePlugins.length === 0 ? (
                <div className="plugins-plugin-grid grid grid-cols-1 gap-3 lg:grid-cols-2" aria-label="Searching plugins" role="status">
                  {[0, 1, 2, 3].map((item) => <PluginSkeletonRow key={item} />)}
                </div>
              ) : homePlugins.length ? (
                <div className="plugins-plugin-grid grid grid-cols-1 gap-3 lg:grid-cols-2">
                  {homePlugins.map((plugin) => (
                    <PluginRow
                      key={plugin.id}
                      plugin={plugin}
                      added={addedPlugins.includes(plugin.id)}
                      pending={installedPluginsLoading || pendingPluginActions.includes(plugin.id)}
                      onOpen={() => openPlugin(plugin)}
                      onToggle={() => togglePlugin(plugin)}
                    />
                  ))}
                </div>
              ) : normalizedHomeSearch ? (
                !searchLoading ? (
                  <div className="flex min-h-[180px] items-center justify-center px-6 text-center">
                    <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-[#202020]">Plugin not found</h2>
                  </div>
                ) : null
              ) : (
                <div className="flex min-h-[140px] flex-col items-center justify-center rounded-[20px] border border-dashed border-[#d4d4d4] bg-white/70 px-6 text-center">
                  <SearchIcon />
                  <h2 className="mt-3 text-[16px] font-semibold">No plugins in this view</h2>
                  <p className="mt-1 text-[13px] text-neutral-500">The directory has not returned any listings yet.</p>
                </div>
              )}
              {!normalizedHomeSearch && loadingMore && (
                <div className="mt-4 plugins-plugin-grid grid grid-cols-1 gap-3 lg:grid-cols-2" aria-label="Loading more plugins" role="status">
                  {[0, 1, 2, 3].map((item) => <PluginSkeletonRow key={item} />)}
                </div>
              )}
              {!normalizedHomeSearch && activeHomeNextCursor ? (
                <div className="mt-6 flex justify-center">
                  <button
                    type="button"
                    onClick={loadMore}
                    disabled={loadingMore}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-[#e4e4e4] bg-white px-5 text-[11px] font-medium transition-colors hover:bg-neutral-50 disabled:cursor-wait disabled:opacity-50"
                  >
                    {loadingMore && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-r-transparent" />}
                    {loadingMore ? "Loading plugins…" : "Load more plugins"}
                  </button>
                </div>
              ) : !normalizedHomeSearch && !searchLoading ? (
                <p className="mt-6 text-center text-[12px] text-neutral-400">You&apos;ve reached the end of the currently available directory.</p>
              ) : null}
            </> : <>
              <section className="mt-1" aria-labelledby="recommended-plugins-heading">
                <div className="plugins-carousel-heading mb-3 flex items-center justify-between gap-3 px-1">
                  <div className="min-w-0"><h2 id="recommended-plugins-heading" className="text-[20px] font-semibold tracking-[-0.025em]">Recommended for you</h2><p className="mt-1 text-[15px] leading-6 text-neutral-500">Selected from integrations used across Scessa.</p></div>
                  {recommendedPlugins.length > 1 && (
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => scrollRecommendedCarousel(-1)}
                        aria-label="Scroll recommended plugins left"
                        title="Previous recommended plugins"
                        className="flex h-9 w-9 items-center justify-center rounded-full border border-[#e5e5e5] bg-white text-neutral-600 transition-colors hover:bg-neutral-50 hover:text-black active:scale-95"
                      >
                        <ChevronLeft />
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollRecommendedCarousel(1)}
                        aria-label="Scroll recommended plugins right"
                        title="Next recommended plugins"
                        className="flex h-9 w-9 items-center justify-center rounded-full border border-[#e5e5e5] bg-white text-neutral-600 transition-colors hover:bg-neutral-50 hover:text-black active:scale-95"
                      >
                        <ChevronRight />
                      </button>
                    </div>
                  )}
                </div>
                {recommendedPlugins.length > 0 ? (
                  <div ref={recommendedCarouselRef} aria-label="Recommended plugins" className="flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    {recommendedPlugins.map((plugin) => (
                      <div key={plugin.id} className="plugins-carousel-card w-[min(86vw,390px)] shrink-0 snap-start">
                        <PluginRow
                          plugin={plugin}
                          added={addedPlugins.includes(plugin.id)}
                          pending={installedPluginsLoading || pendingPluginActions.includes(plugin.id)}
                          onOpen={() => openPlugin(plugin)}
                          onToggle={() => togglePlugin(plugin)}
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="py-2 text-[12px] text-neutral-400">Recommended integrations will appear when platform-wide installation data is available.</p>
                )}
              </section>
              <section className="mt-8" aria-labelledby="featured-plugins-heading">
                <div className="plugins-carousel-heading mb-3 flex items-center justify-between gap-3 px-1">
                  <div className="min-w-0">
                    <h2 id="featured-plugins-heading" className="text-[20px] font-semibold tracking-[-0.025em]">Featured</h2>
                    <p className="mt-1 text-[15px] leading-6 text-neutral-500">Hand-picked integrations to get started.</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {featuredPlugins.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowAllFeatured((current) => !current)}
                        aria-expanded={showAllFeatured}
                        aria-controls="featured-plugins-list"
                        className="inline-flex h-9 items-center justify-center rounded-full border border-[#e5e5e5] bg-white px-3.5 text-[12px] font-semibold text-neutral-700 transition-colors hover:bg-neutral-50 active:scale-[0.98]"
                      >
                        {showAllFeatured ? "Show less" : "View all"}
                      </button>
                    )}
                    {!showAllFeatured && featuredPlugins.length > 1 && (
                      <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => scrollFeaturedCarousel(-1)}
                        disabled={!featuredCanScrollLeft}
                        aria-label="Scroll featured plugins left"
                        title="Previous featured plugins"
                        className="flex h-9 w-9 items-center justify-center rounded-full border border-[#e5e5e5] bg-white text-neutral-600 transition-colors hover:bg-neutral-50 hover:text-black active:scale-95 disabled:cursor-not-allowed disabled:border-[#ededed] disabled:bg-[#f3f3f3] disabled:text-[#c7c7c7] disabled:hover:bg-[#f3f3f3]"
                      >
                        <ChevronLeft />
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollFeaturedCarousel(1)}
                        disabled={!featuredCanScrollRight}
                        aria-label="Scroll featured plugins right"
                        title="Next featured plugins"
                        className="flex h-9 w-9 items-center justify-center rounded-full border border-[#e5e5e5] bg-white text-neutral-600 transition-colors hover:bg-neutral-50 hover:text-black active:scale-95 disabled:cursor-not-allowed disabled:border-[#ededed] disabled:bg-[#f3f3f3] disabled:text-[#c7c7c7] disabled:hover:bg-[#f3f3f3]"
                      >
                        <ChevronRight />
                      </button>
                    </div>
                    )}
                  </div>
                </div>
                {featuredPlugins.length > 0 ? (
                  showAllFeatured ? (
                    <div id="featured-plugins-list" className="plugins-plugin-grid grid grid-cols-1 gap-3 lg:grid-cols-2" aria-label="All featured plugins">
                      {featuredPlugins.map((plugin) => (
                        <PluginRow
                          key={plugin.id}
                          plugin={plugin}
                          added={addedPlugins.includes(plugin.id)}
                          pending={installedPluginsLoading || pendingPluginActions.includes(plugin.id)}
                          onOpen={() => openPlugin(plugin)}
                          onToggle={() => togglePlugin(plugin)}
                        />
                      ))}
                    </div>
                  ) : (
                    <div ref={featuredCarouselRef} id="featured-plugins-list" aria-label="Featured plugins" className="w-full overflow-x-auto overflow-y-hidden scroll-smooth snap-x snap-mandatory pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                      <div ref={featuredTrackRef} className="flex w-max min-w-full gap-3">
                        {visibleFeaturedPlugins.map((plugin) => (
                          <div key={plugin.id} className="plugins-carousel-card w-[min(86vw,390px)] shrink-0 snap-start">
                            <PluginRow
                              plugin={plugin}
                              added={addedPlugins.includes(plugin.id)}
                              pending={installedPluginsLoading || pendingPluginActions.includes(plugin.id)}
                              onOpen={() => openPlugin(plugin)}
                              onToggle={() => togglePlugin(plugin)}
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                ) : (
                  <p className="py-2 text-[12px] text-neutral-400">Featured plugins will appear when curated listings are available.</p>
                )}
              </section>

              <div className="mt-9 space-y-8">
                {categories.map((category) => {
                  const items = homePlugins.filter((plugin) => getDirectoryCategory(plugin) === category);
                  if (normalizedHomeSearch && !items.length) return null;
                  return (
                    <section key={category} className="plugins-category-section">
                      <div className="mb-3 px-1">
                        <div className="plugins-category-heading flex min-w-0 items-center gap-1">
                          <h2 className="min-w-0 text-[20px] font-semibold tracking-[-0.025em]">{category}</h2>
                          <button
                            type="button"
                            onClick={() => openCategory(category)}
                            aria-label={`View all ${category} apps and plugins`}
                            title={`View all ${category}`}
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-neutral-500 transition-all hover:bg-white hover:text-black hover:shadow-sm active:scale-95"
                          >
                            <ChevronRight />
                          </button>
                          <span className="ml-1 text-[13px] text-neutral-400">{items.length ? `${items.length} loaded` : "Browse all"}</span>
                        </div>
                        <p className="mt-1 max-w-[760px] text-[14px] leading-6 text-neutral-500">
                          {categoryDescriptions[category]}
                        </p>
                      </div>
                      {items.length ? (
                        <div className="plugins-plugin-grid grid grid-cols-1 gap-3 lg:grid-cols-2">
                          {items.slice(0, 4).map((plugin) => (
                            <PluginRow
                              key={plugin.id}
                              plugin={plugin}
                              added={addedPlugins.includes(plugin.id)}
                              hideToggle={true}
                              pending={false}
                              onOpen={() => openPlugin(plugin)}
                              onToggle={() => undefined}
                            />
                          ))}
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openCategory(category)}
                          className="w-full rounded-[16px] border border-dashed border-[#dedede] bg-white/60 px-4 py-4 text-left text-[15px] leading-6 text-neutral-500 transition-colors hover:bg-white"
                        >
                          Open this category to browse its full catalogue <span aria-hidden="true">→</span>
                        </button>
                      )}
                    </section>
                  );
                })}
              </div>
              {homePlugins.length === 0 && <div className="mt-8 flex min-h-[140px] flex-col items-center justify-center rounded-[20px] border border-dashed border-[#d4d4d4] bg-white/70 px-6 text-center"><SearchIcon/><h2 className="mt-3 text-[13px] font-semibold">No plugins found</h2><p className="mt-1 text-[11px] text-neutral-500">Try another search.</p></div>}

            </>}
            {!showInstalledPlugins && !showConnectedPlugins && !selectedCategory && !normalizedHomeSearch && directoryError && <p className="mt-6 rounded-[14px] border border-[#e8e8e8] bg-white px-4 py-3 text-[11px] leading-5 text-neutral-500">Live marketplace is not connected yet. Showing the starter catalogue. Backend endpoint: /api/plugins/catalog.</p>}
            {!normalizedHomeSearch && (!selectedCategory || !normalizedCategorySearch) && notice && <div role="status" className="mt-6 flex items-start justify-between gap-3 rounded-[14px] border border-black/[0.07] bg-white px-4 py-3 text-[11px] leading-5 text-neutral-600"><span>{notice}</span><button type="button" aria-label="Dismiss notification" onClick={() => setNotice("")} className="shrink-0 rounded-full p-1 text-neutral-400 hover:bg-black/[0.05]"><CloseIcon/></button></div>}
            </>}
          </div>
        </div>
      )}

      {/* Custom integration forms */}
      {!selectedPlugin && customEditor && <div className="plugin-dialog-overlay absolute inset-0 z-50 flex items-center justify-center bg-black/20 p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) setCustomEditor(null); }}>{customEditor === "mcp" ? <section role="dialog" aria-modal="true" aria-labelledby="custom-mcp-title" className="plugin-dialog-panel w-full max-w-[430px] rounded-[22px] border border-black/[0.07] bg-white p-6 shadow-[0_20px_60px_rgba(0,0,0,0.15)]"><div className="flex items-center justify-between gap-3"><div><h2 id="custom-mcp-title" className="text-[16px] font-semibold">Custom MCP Server</h2><p className="mt-1 text-[11px] text-neutral-500">Register a server endpoint in your directory.</p></div><button type="button" aria-label="Close MCP server form" onClick={() => setCustomEditor(null)} className="flex h-8 w-8 items-center justify-center rounded-full text-neutral-500 hover:bg-black/[0.05]"><CloseIcon/></button></div><form onSubmit={saveMcpServer} className="mt-5 space-y-4"><label className="block"><span className="mb-2 block text-[11px] font-medium text-neutral-600">Server name</span><input required value={mcpName} onChange={(event) => setMcpName(event.target.value)} placeholder="My MCP server" className="h-11 w-full rounded-[12px] border border-[#e5e5e5] bg-white px-3 text-[12px] outline-none focus:border-black/30"/></label><label className="block"><span className="mb-2 block text-[11px] font-medium text-neutral-600">Server endpoint URL</span><input required type="url" value={mcpEndpoint} onChange={(event) => setMcpEndpoint(event.target.value)} placeholder="https://example.com/mcp" className="h-11 w-full rounded-[12px] border border-[#e5e5e5] bg-white px-3 text-[12px] outline-none focus:border-black/30"/></label><label className="block"><span className="mb-2 block text-[11px] font-medium text-neutral-600">Transport</span><select value={mcpTransport} onChange={(event) => setMcpTransport(event.target.value as Transport)} className="h-11 w-full rounded-[12px] border border-[#e5e5e5] bg-white px-3 text-[12px] outline-none focus:border-black/30"><option value="streamable-http">Streamable HTTP</option><option value="sse">Server-Sent Events (SSE)</option></select></label><p className="text-[10px] leading-5 text-neutral-400">This saves the server configuration in this browser. Secure authentication, server discovery and tool execution must be completed by the Scessa backend before the server can run.</p><div className="flex justify-end gap-2 pt-1"><button type="button" onClick={() => setCustomEditor(null)} className="h-10 rounded-full px-4 text-[11px] font-medium text-neutral-600 hover:bg-neutral-100">Cancel</button><button type="submit" className="h-10 rounded-full bg-black px-5 text-[11px] font-medium text-white hover:bg-neutral-800">Save server</button></div></form></section> : <section role="dialog" aria-modal="true" aria-labelledby="create-custom-plugin-title" className="plugin-dialog-panel w-full max-w-[430px] rounded-[22px] border border-black/[0.07] bg-white p-6 shadow-[0_20px_60px_rgba(0,0,0,0.15)]"><div className="flex items-center justify-between gap-3"><div><h2 id="create-custom-plugin-title" className="text-[16px] font-semibold">Create Custom Plugin</h2><p className="mt-1 text-[11px] text-neutral-500">Add a custom integration to your directory.</p></div><button type="button" aria-label="Close custom plugin form" onClick={() => setCustomEditor(null)} className="flex h-8 w-8 items-center justify-center rounded-full text-neutral-500 hover:bg-black/[0.05]"><CloseIcon/></button></div><form onSubmit={saveCustomPlugin} className="mt-5 space-y-3"><label className="block"><span className="mb-2 block text-[11px] font-medium text-neutral-600">Plugin name</span><input required value={customPluginName} onChange={(event) => setCustomPluginName(event.target.value)} placeholder="Plugin name" className="h-10 w-full rounded-[12px] border border-[#e5e5e5] bg-white px-3 text-[12px] outline-none focus:border-black/30"/></label><label className="block"><span className="mb-2 block text-[11px] font-medium text-neutral-600">Description</span><textarea value={customPluginDescription} onChange={(event) => setCustomPluginDescription(event.target.value)} placeholder="What does this plugin do?" rows={2} className="w-full resize-none rounded-[12px] border border-[#e5e5e5] bg-white px-3 py-2.5 text-[12px] outline-none focus:border-black/30"/></label><label className="block"><span className="mb-2 block text-[11px] font-medium text-neutral-600">Category</span><select value={customPluginCategory} onChange={(event) => setCustomPluginCategory(event.target.value as DirectoryCategory)} className="h-10 w-full rounded-[12px] border border-[#e5e5e5] bg-white px-3 text-[12px] outline-none focus:border-black/30">{categories.map((category) => <option key={category} value={category}>{category}</option>)}</select></label><label className="block"><span className="mb-2 block text-[11px] font-medium text-neutral-600">Official website URL (optional)</span><input type="url" value={customPluginWebsite} onChange={(event) => setCustomPluginWebsite(event.target.value)} placeholder="https://example.com" className="h-10 w-full rounded-[12px] border border-[#e5e5e5] bg-white px-3 text-[12px] outline-none focus:border-black/30"/></label><label className="block"><span className="mb-2 block text-[11px] font-medium text-neutral-600">Logo image URL (optional)</span><input type="url" value={customPluginLogo} onChange={(event) => setCustomPluginLogo(event.target.value)} placeholder="https://example.com/logo.svg" className="h-10 w-full rounded-[12px] border border-[#e5e5e5] bg-white px-3 text-[12px] outline-none focus:border-black/30"/></label><div className="flex justify-end gap-2 pt-1"><button type="button" onClick={() => setCustomEditor(null)} className="h-10 rounded-full px-4 text-[11px] font-medium text-neutral-600 hover:bg-neutral-100">Cancel</button><button type="submit" className="h-10 rounded-full bg-black px-5 text-[11px] font-medium text-white hover:bg-neutral-800">Create plugin</button></div></form></section>}</div>}
    </main>
  );
}