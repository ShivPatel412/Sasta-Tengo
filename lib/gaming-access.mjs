// This capability enables only authenticated Gaming Studio intake/actions.
// It does not enable general dashboard writes or publishing workflows.
export function gamingIntakeEnabled(env=process.env) {
 const key=env.STUDIO_N8N_WEBHOOK_KEY;
 return env.STUDIO_INTAKE_ENABLED==='1'&&typeof key==='string'&&key.length>=32&&!/[\r\n]/.test(key);
}
