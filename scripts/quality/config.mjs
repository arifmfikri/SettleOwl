import { readFileSync } from 'fs';
import { join } from 'path';

export function readConfig(root = process.cwd()) {
  const configPath = join(root, 'quality.config.json');
  const content = readFileSync(configPath, 'utf8');
  const config = JSON.parse(content);

  if (Object.keys(config).length !== 4 || !config.repository || !config.organization || !config.projectKey || !config.region) {
    throw new Error('Missing required fields: repository, organization, projectKey, region');
  }

  if (typeof config.repository !== 'string' || typeof config.organization !== 'string' ||
      typeof config.projectKey !== 'string' || typeof config.region !== 'string') {
    throw new Error('All configuration values must be strings');
  }

  const repoRegex = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/;
  const orgAndKeyRegex = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;

  if (!repoRegex.test(config.repository) || config.repository.split('/').some(part => part === '.' || part === '..')) {
    throw new Error('Invalid repository format');
  }

  if (!orgAndKeyRegex.test(config.organization)) {
    throw new Error('Invalid organization format');
  }

  if (!orgAndKeyRegex.test(config.projectKey)) {
    throw new Error('Invalid project key format');
  }

  const validRegions = ['EU', 'US', 'AU'];
  if (!validRegions.includes(config.region)) {
    throw new Error('Invalid region. Must be one of: EU, US, AU');
  }

  const hostMap = {
    'EU': 'https://sonarcloud.io',
    'US': 'https://sonarqube.us',
    'AU': 'https://sonarqube.au'
  };

  return { ...config, host: hostMap[config.region] };
}
