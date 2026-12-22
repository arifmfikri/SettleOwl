import {describe,it,expect,vi} from 'vitest';
import {proveGate} from '../../scripts/quality/gate.mjs';

const mockFetch = vi.fn();

const baseArgs = {
  config: {projectKey: 'demo', host: 'https://sonarcloud.io', region: 'EU', organization: 'demo'},
  sha: 'a'.repeat(40), scan: 'success',
  report: {serverUrl: 'https://sonarcloud.io', projectKey: 'demo', ceTaskId: 't1'},
  token: 'dummy', request: mockFetch
};

describe('proveGate', () => {
  it('returns PASSED with CE success, search found, quality OK', async () => {
    mockFetch.mockReset();

    const ceRes = {task: {id: 't1', status: 'SUCCESS', componentKey: 'demo', analysisId: 'A1'}};
    mockFetch.mockResolvedValueOnce(Response.json(ceRes));

    const searchRes = {analyses: [{key: 'A1', revision: 'a'.repeat(40)}]};
    mockFetch.mockResolvedValueOnce(Response.json(searchRes));

    const qualityRes = {projectStatus: {status: 'OK'}};
    mockFetch.mockResolvedValueOnce(Response.json(qualityRes));

    const args = baseArgs;

    const result = await proveGate(args);

    expect(result.gate).toBe('PASSED');
    expect(mockFetch.mock.calls.length).toBe(3);
    expect(mockFetch.mock.calls[mockFetch.mock.calls.length - 1][0]).toContain('analysisId=A1');
  });

  it.each([
    ['A1', 'b'.repeat(40), 'demo'],
    ['A2', 'a'.repeat(40), 'demo'],
    ['A1', 'a'.repeat(40), 'other']
  ])('returns UNKNOWN for nonmatching evidence %s %s %s', async (key, revision, componentKey) => {
    mockFetch.mockReset();

    const ceRes = {task: {id: 't1', status: 'SUCCESS', componentKey, analysisId: 'A1'}};
    mockFetch.mockResolvedValueOnce(Response.json(ceRes));

    const searchRes = {analyses: [{key, revision}]};
    mockFetch.mockResolvedValueOnce(Response.json(searchRes));

    const qualityRes = {projectStatus: {status: 'OK'}};
    mockFetch.mockResolvedValueOnce(Response.json(qualityRes));

    const args = baseArgs;

    const result = await proveGate(args);

    expect(result.gate).toBe('UNKNOWN');
  });

  it('returns UNKNOWN on network error', async () => {
    mockFetch.mockReset();

    mockFetch.mockImplementationOnce(() => Promise.reject(new Error('Network error')));

    const args = baseArgs;

    expect((await proveGate(args)).gate).toBe('UNKNOWN');
  });

  it('returns UNKNOWN with scan failure and OK', async () => {
    mockFetch.mockReset();

    const ceRes = {task: {id: 't1', status: 'SUCCESS', componentKey: 'demo', analysisId: 'A1'}};
    mockFetch.mockResolvedValueOnce(Response.json(ceRes));

    const searchRes = {analyses: [{key: 'A1', revision: 'a'.repeat(40)}]};
    mockFetch.mockResolvedValueOnce(Response.json(searchRes));

    const qualityRes = {projectStatus: {status: 'OK'}};
    mockFetch.mockResolvedValueOnce(Response.json(qualityRes));

    const args = { ...baseArgs, scan: 'failure' };

    const result = await proveGate(args);

    expect(result.gate).toBe('UNKNOWN');
  });

  it('returns UNKNOWN with bad server response', async () => {
    mockFetch.mockReset();

    const ceRes = {task: {id: 't1', status: 'SUCCESS', componentKey: 'demo', analysisId: 'A1'}};
    mockFetch.mockResolvedValueOnce(Response.json(ceRes));

    const searchRes = {analyses: [{key: 'A1', revision: 'a'.repeat(40)}]};
    mockFetch.mockResolvedValueOnce(Response.json(searchRes));

    const qualityRes = {projectStatus: {status: 'UNKNOWN', reason: 'Server error'}};
    mockFetch.mockResolvedValueOnce(Response.json(qualityRes));

    const args = baseArgs;

    const result = await proveGate(args);

    expect(result.gate).toBe('UNKNOWN');
  });

  it('returns FAILED with ERROR status', async () => {
    mockFetch.mockReset();

    const ceRes = {task: {id: 't1', status: 'SUCCESS', componentKey: 'demo', analysisId: 'A1'}};
    mockFetch.mockResolvedValueOnce(Response.json(ceRes));

    const searchRes = {analyses: [{key: 'A1', revision: 'a'.repeat(40)}]};
    mockFetch.mockResolvedValueOnce(Response.json(searchRes));

    const qualityRes = {projectStatus: {status: 'ERROR'}};
    mockFetch.mockResolvedValueOnce(Response.json(qualityRes));

    const args = { ...baseArgs, scan: 'failure' };

    const result = await proveGate(args);

    expect(result.gate).toBe('FAILED');
  });
});
