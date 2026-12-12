# Shiv OS visual approval batch

Scope is D6-01 through D6-04. The written brief supplied the visual direction. No reference image files were available in the attachment.

## Source and audit

Started from the validated image revision 9f8e46a09b82fd0af86d92f464f4c6773b24d27e. The original recovery checkout and its index are separate. The master dashboard uses the existing catch-all page, authenticated session/preferences provider, settings, module widgets, and command palette. Login, non-master shell and route definitions still use their existing contracts. Existing widget order, visibility and density use the original settings storage. Full drag/resizing is outside this approval batch.

| Group | Preserved entry points |
| --- | --- |
| Today | Overview, existing widget settings, notices and activity |
| Calendar | Appointments, including existing calendar and booking tools |
| Workspace | Tasks, Projects, CRM, Contacts, Forms, Appointments |
| Portfolio | Projects, Experience, Types, GitHub drafts |
| Money | Business Hub |
| Automation | Automation Center, Server Control |
| AI Lab | Models, Knowledge Base, Prompt Library |
| Studio | Gaming Studio, Gaming V7 |
| More | Job Hunter, Roadmap, Idea Vault, Settings |

Route aliases for Types and Approvals are preserved. Record-specific URLs and module permissions use the baseline implementation. Browser route smoke verifies section access and aliases. Full existing module CRUD was not repeated in the design batch.

## Visual system

ShivShell reuses the command palette, bell, theme selector and authenticated actions. Desktop navigation uses a selected pill, and mobile navigation uses a keyboard-operable disclosure. Secondary links expose existing pages. Theme, focus and surface colors live in CSS variables. Manrope is already self-hosted. ShivToday uses a hero card, a date strip, two card layouts and existing overview widgets beneath. Muted but darker text meets the palette's need for legible small labels. CSS shape layers and bounded animation provide the hero accent. Reduced-motion styling and system theme support use the existing platform preferences.

Today queries existing authenticated task and appointment APIs. Date calculations use Asia/Kolkata. Counts and percentages are based on the selected day's dated tasks. If the result has more than the bounded fetch cap, percentage is withheld. Server labels are driven by current backend health. Offline, absent and undated information is not counted as scheduled.

## Remaining after visual approval

D6-05 covers unified Calendar (project deadlines/events and schedule readbacks), personal Money (classified personal ledger, bills and subscription data). The current tab entries link to Appointments and Business Hub. D6-06 will restyle each module's interiors. D6-07 covers expanded layout controls. Additional Today widgets for quick notes, personal finance, date-specific habits/reminders, AI availability and Job Hunter activity depend on their scoped read models. Existing overview widgets remain available for infrastructure, activity, automation and projects. D6-08 covers the final redesign and full cross-module acceptance.

## Design references

Applied visual hierarchy, responsive access, restrained motion and a consistent visual system. The external pages were reviewed without running installer commands. [Frontend design](https://www.ui-skills.com/skills/anthropics/frontend-design) · [Animations](https://www.ui-skills.com/skills/emilkowalski/improve-animations) · [UI/UX Pro Max](https://www.ui-skills.com/skills/nextlevelbuilder/ui-ux-pro-max) · [Design taste](https://www.ui-skills.com/skills/leonxlnx/taste-skill)
