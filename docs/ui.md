# UI structure and design system

Status: in use from Milestone 1. Pages appear in the navigation when their milestone is built.

## Navigation

A page appears in the sidebar only when its feature works. There are no disabled items and no "coming soon" pages. The same applies to the notification bell (M2) and the assistant panel (M6).

| Page | Route after `/w/{slug}` | From | Content | Data source |
| --- | --- | --- | --- | --- |
| Overview | `/` | M1 | KPI cards, tasks created and finished per week, project progress, upcoming milestones, recent activity | Live application tables; cached from M2 |
| Projects | `/projects`, `/projects/{key}` | M1 | List with progress. Detail tabs: Board, Tasks, Sprints, Milestones, Activity | Live |
| Tasks | `/tasks`, `/tasks/{key}` | M1 | All tasks with filters; a "My tasks" filter; task detail with comments and history | Live |
| Sprints | `/sprints`, `/sprints/{id}` | M1 | Planning view (backlog beside sprint), active sprint, completion dialog, velocity; burndown from M4 | Live |
| Teams | `/teams`, `/teams/{id}` | M1 | Members, projects, open work | Live |
| Settings | `/settings/...` | M1 | Profile, password, workspace, members and invitations. M2: notifications. M3: environments and tokens. M6: AI | Live |
| Deployments | `/deployments`, `/deployments/{id}` | M3 | Four delivery metrics, version running in each environment, history table, workflow steps, commits, delivered tasks | Live |
| Infrastructure | `/infrastructure` | M3 | Health of API, worker, database, Redis and RabbitMQ; queue depth; oldest unpublished event | Health endpoints |
| Activity | `/activity` | M4 | Everything that happened in the workspace, filtered by project, person, kind and date | Live |
| Engineering Insights | `/insights` | M4 | Sprint flow, cycle time, time in each status, longest waiting work, work distribution. M6: written summary | Status spans and sprint memberships |
| Analytics | `/analytics` | M5 | Long-term trends with filters for date, project and team (its projects of today); weeks up to half a year, then months; age of the data; link to Metabase | Marts |
| AI Assistant | `/assistant` | M6 | Conversations with cited records; also a panel on every page, and summaries on Insights and on a project's Reports | Retrieval and metric queries |

**Insights or Analytics?** Insights explains how current work flows and what to change this sprint. Analytics explores long-term trends across projects.

Public pages: sign in, sign up, accept invitation. A user without a workspace is taken to "Create a workspace".

Infrastructure shows the health of the DevTrack installation itself, so component health is visible only to workspace owners and admins. This is acceptable while one operator runs the installation. A hosted service with several customers would need a separate operator role.

## Layouts

Overview, taking its structure from reference 1:

```text
┌────────────┬────────────────────────────────────────────────────────┐
│ DevTrack   │ Overview       [ Search tasks and projects  / ]   (AM) │
│ ▾ Workspace├────────────────────────────────────────────────────────┤
│            │ Demonstration data                                     │
│ ▌Overview  │ ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐    │
│  Projects  │ │Due 7 days│ │Overdue   │ │Active    │ │Finished  │    │
│  Tasks     │ │          │ │          │ │projects  │ │this week │    │
│  Sprints   │ └──────────┘ └──────────┘ └──────────┘ └──────────┘    │
│  Teams     │ ┌─────────────────────────────┐ ┌──────────────────┐   │
│            │ │ Created and finished        │ │ Recent activity  │   │
│            │ │ per week                    │ │ who, what, when  │   │
│            │ └─────────────────────────────┘ │                  │   │
│            │ ┌──────────────┐┌─────────────┐ │                  │   │
│            │ │Project       ││Upcoming     │ │                  │   │
│  Settings  │ │progress      ││milestones   │ │                  │   │
│            │ └──────────────┘└─────────────┘ └──────────────────┘   │
└────────────┴────────────────────────────────────────────────────────┘
```

Each KPI card opens the task list with the matching filter, so every number can be checked.

| Page | Taken from the references | Different in DevTrack |
| --- | --- | --- |
| Overview | 1: sidebar, KPI row, chart beside a feed | Gauge and pie are replaced by progress bars, which are easier to compare |
| Analytics | 2: filter row, chart grid | Fixed, tested charts; free exploration happens in Metabase |
| Deployments | 3: metric cards above a history table | Workflow failure and production failure are shown separately |
| Engineering Insights | 4: sprint flow and work distribution | Open load per person, no ranking |

## Responsive behaviour

| Width | Navigation | Content |
| --- | --- | --- |
| From 1280 px | Full sidebar, 240 px | Multi-column. The assistant panel opens over the content, and from 1536 px beside it |
| 768 to 1279 px | Icon rail with labels on focus and hover | Two columns |
| Below 768 px | Drawer behind a menu button | One column; tables leave out less important columns; the board shows one column at a time with a status switch |

Dragging is never the only way to move a card. Every card has a "Move to" menu, and the board can be used with the keyboard.

## Answers of the assistant

Recorded facts come first, as plain sentences. Small numbers after a sentence link to its sources, which are listed below with the values that were read. Suggestions stand in a dashed box with the title "Suggested by the assistant, not recorded". What the records do not say is written last. The page always names who wrote the answer. Text of an answer is shown as text, never as HTML or Markdown.

## Design tokens

The nine starting colors from the brief are kept. Contrast was calculated with the WCAG formula, and it leads to three rules:

- **Primary buttons use dark text.** White on `#818CF8` is 2.98:1, below the required 4.5:1. `#0B1220` on it is 6.28:1.
- **`#29354A` only separates areas.** At 1.29:1 on a card it cannot mark the edge of an input. Inputs use `#64748B`, at 3.35:1 (3:1 is required).
- **`#64748B` is never text.** Secondary text uses `#94A3B8`.

| Token | Value | On background / sidebar / card | Use |
| --- | --- | --- | --- |
| `background` | `#0B1220` | | Page |
| `sidebar` | `#111A2B` | | Navigation |
| `card` | `#182235` | | Panels, dialogs |
| `border` | `#29354A` | 1.52 / 1.41 / 1.29 | Dividers only |
| `text` | `#F1F5F9` | 17.09 / 15.89 / 14.53 | Main text |
| `primary` | `#818CF8` | 6.28 / 5.84 / 5.34 | Actions, links, selection |
| `secondary` | `#2DD4BF` | 10.06 / 9.35 / 8.55 | Second accent |
| `text-muted` (added) | `#94A3B8` | 7.30 / 6.79 / 6.21 | Labels, metadata |
| `border-strong` (added) | `#64748B` | 3.93 / 3.66 / 3.35 | Input edges |
| `success` (added) | `#4ADE80` | 10.74 / 9.99 / 9.14 | Succeeded |
| `warning` (added) | `#FBBF24` | 11.22 / 10.43 / 9.54 | Due soon, degraded |
| `danger` (added) | `#F87171` | 6.77 / 6.29 / 5.76 | Overdue, failed, destructive |

Color never carries meaning alone; a status always has a word or an icon too. 

Chart series use five colors in a fixed order: `#7C86F5`, `#1FA896`, `#C98A1B`, `#D9589B`, `#3B9BD9`. They were checked by calculation on the card color for lightness, contrast and the common kinds of color blindness. The brand colors above failed that check, so charts do not use them.

- **Type:** Inter, served with the application. Sizes 12, 14, 16, 20, 24 and 32 px. Numbers in tables and KPIs use tabular figures.
- **Spacing:** 4 px steps; cards have 20 px padding and 16 px gaps.
- **Radius:** 6 px for controls, 10 px for cards.
- **Motion:** 150 ms for state changes, 200 ms for panels, none when the system asks for reduced motion.
- **Focus:** a 2 px `primary` outline with a 2 px offset on every interactive element.
- **Theme:** dark only. Components use token names, never raw colors, so a light theme can be added later.

## Shared components

| Group | Components |
| --- | --- |
| Shell | AppShell, Sidebar, Header, WorkspaceSwitcher, DemoLabel |
| Controls | Button, IconButton, Field, Select, DatePicker, Tabs, Menu |
| Display | Card, KpiCard, Badge, Avatar, ProgressBar, DataTable, Timeline |
| Overlays | Dialog, Drawer, Toast |
| States | Skeleton, EmptyState, ErrorState |
| Charts | ChartCard with BarChart, LineChart and, from M4, FlowChart; each has a table view of its data |

Every page that loads data has four designed states: loading, empty with a next step, error with a retry, and ready. Native elements such as `<dialog>` and `<input type="date">` come first; a library is added only when they are not enough.
