async function proveGate({ config, sha, scan, report, token, request = fetch }) {
  try {
    if (!config.host || !token || !/^[a-f0-9]{40}$/.test(sha)) {
      throw new Error('Missing required fields: config.host or token');
    }

    const validHosts = ['https://sonarcloud.io', 'https://sonarqube.us', 'https://sonarqube.au'];
    if (!validHosts.includes(config.host)) {
      throw new Error(`Invalid host: ${config.host}. Must be one of ${validHosts.join(', ')}`);
    }

    if (report.serverUrl !== config.host) {
      throw new Error(`serverUrl mismatch: report has ${report.serverUrl}, config expects ${config.host}`);
    }

    if (report.projectKey !== config.projectKey) {
      throw new Error(`projectKey mismatch: report has ${report.projectKey}, config expects ${config.projectKey}`);
    }

    if (typeof report.ceTaskId !== 'string' || !/^[\w-]{1,160}$/.test(report.ceTaskId)) {
      throw new Error('Invalid ceTaskId format');
    }

    const ceTaskUrl = `${config.host}/api/ce/task?id=${report.ceTaskId}`;
    if (report.ceTaskUrl !== undefined && report.ceTaskUrl !== ceTaskUrl) throw new Error('Unexpected task URL');
    const taskReq = await request(ceTaskUrl, {
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: { Authorization: 'Bearer ' + token }
    });

    if (!taskReq.ok || !taskReq.json) {
      throw new Error(`Failed to fetch task: ${taskReq.status} ${taskReq.statusText}`);
    }

    const { task } = await taskReq.json();

    if (task.id !== report.ceTaskId) {
      throw new Error(`Task ID mismatch: expected ${report.ceTaskId}, got ${task.id}`);
    }

    if (task.status !== 'SUCCESS') {
      throw new Error(`Task status is ${task.status}, not SUCCESS`);
    }

    if (task.componentKey !== config.projectKey) {
      throw new Error(`Component key mismatch: expected ${config.projectKey}, got ${task.componentKey}`);
    }

    if (typeof task.analysisId !== 'string' || !/^[\w-]{1,160}$/.test(task.analysisId)) {
      throw new Error('Invalid analysisId format');
    }

    if (task.organization !== undefined && task.organization !== config.organization) {
      throw new Error('Unexpected task organization');
    }

    const projectKey = encodeURIComponent(config.projectKey);
    const searchUrl = `${config.host}/api/project_analyses/search?project=${projectKey}&branch=main&ps=100`;
    const analysesReq = await request(searchUrl, {
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: { Authorization: 'Bearer ' + token }
    });

    if (!analysesReq.ok || !analysesReq.json) {
      throw new Error(`Failed to fetch project analyses: ${analysesReq.status} ${analysesReq.statusText}`);
    }

    const analyses = await analysesReq.json();
    const foundAnalysis = analyses.analyses.find(a => a.key === task.analysisId && a.revision === sha);

    if (!foundAnalysis) {
      throw new Error(`Analysis not found in project: ${task.analysisId} revision ${sha}`);
    }

    const statusUrl = new URL('/api/qualitygates/project_status', config.host);
    statusUrl.searchParams.set('analysisId', task.analysisId);
    if (statusUrl.origin !== config.host) throw new Error('Unexpected status URL');
    const statusReq = await request(statusUrl.href, {
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: { Authorization: 'Bearer ' + token }
    });

    if (!statusReq.ok || !statusReq.json) {
      throw new Error(`Failed to fetch quality gate status: ${statusReq.status} ${statusReq.statusText}`);
    }

    const statusData = await statusReq.json();
    const { projectStatus } = statusData;

    if (projectStatus.status === 'ERROR') {
      return { gate: 'FAILED', analysisId: task.analysisId };
    }

    if (scan === 'success' && projectStatus.status === 'OK') {
      return { gate: 'PASSED', analysisId: task.analysisId };
    }

    return { gate: 'UNKNOWN', analysisId: task.analysisId };

  } catch {
    return { gate: 'UNKNOWN', analysisId: null };
  }
}

export { proveGate };
