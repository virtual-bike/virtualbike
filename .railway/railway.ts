import { defineRailway, project, service } from 'railway/iac'

export default defineRailway(() => {
  const web = service('virtualbike', {
    source: { type: 'github', repo: 'virtual-bike/virtualbike', branch: 'main' },
    build: { builder: 'RAILPACK', buildCommand: 'npm run build' },
    deploy: {
      startCommand: 'npm start',
      // One process owns every room and its WebSocket connections.
      numReplicas: 1,
      sleepApplication: true,
      healthcheckPath: '/healthz',
      healthcheckTimeout: 60,
      restartPolicyType: 'ON_FAILURE',
      restartPolicyMaxRetries: 3,
    },
  })
  return project('VirtualBike', { resources: [web] })
})
