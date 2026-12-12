# D6-05 Calendar and Money

Calendar has Month, Week, Day and Agenda views in Asia/Kolkata. It uses the existing authenticated appointment, task and project-workspace APIs. Project details are limited to ten workspaces with milestones and the UI identifies partial results. Existing appointments, tasks and milestones open their owning modules. Workflow schedules have a separate link to Automation Center.

Personal events and the INR personal ledger use separate account-scoped browser stores. Neither writes to the application databases. Business Hub and its ledger remain separate. Money tracks dated income, expenses, bills, subscription charges and savings goals. It totals confirmed payments, displays unpaid bills separately, and includes period filters, distribution and weekly spending. Browser storage is local to the signed-in account on that browser and has no server sync, backup or automatic recurring charge generation. A future durable personal-finance migration needs its own schema and approval.

No server API permissions, production schema, routing, notification or automation settings are changed by this release.
