import {it,expect} from 'vitest';
import {inspect} from '../../scripts/quality/schema.mjs';

// Synthetic fixture
const config={projectKey:'test_fixture',repository:'demo/fixture',organization:'demo',region:'EU'};
const sha='a'.repeat(40);
const fingerprint='b'.repeat(64);
const expected={config,sha,fingerprint};

const evidence = {
  ...config,
   schemaVersion:1,
  refType:'branch',
  branch:'main',
  sha,
  timestamp:'2026-12-21T12:00:00.000Z',
  tests:'PASSED',
  scan:'success',
  gate:'PASSED',
  analysisId:'analysis_1',
  runUrl:'https://github.com/demo/fixture/actions/runs/12',
  fingerprint
};

// Test valid input returns PASSED
it('valid input gives PASSED', () => {
  const raw = { ...evidence };
  expect(inspect(raw,expected)).toBe('PASSED');
});

// Test changed values return STALE
it('changed SHA gives STALE', () => {
  const raw = { ...evidence, sha:'c'.repeat(40) };
  expect(inspect(raw,expected)).toBe('STALE');
});

it('changed projectKey gives STALE', () => {
  const raw = { ...evidence };
  raw.projectKey='different_key';
  expect(inspect(raw,expected)).toBe('STALE');
});

it('different ref type gives STALE', () => {
  expect(inspect({...evidence, refType:'pull_request'}, expected)).toBe('STALE');
});

it('changed branch gives STALE', () => {
  const raw = { ...evidence, branch:'feature/x' };
  expect(inspect(raw,expected)).toBe('STALE');
});

it('changed fingerprint gives STALE', () => {
  const raw = { ...evidence, fingerprint:'c'.repeat(64) };
  expect(inspect(raw,expected)).toBe('STALE');
});

// Test invalid schema, missing analysisId returns UNKNOWN
it('malformed SHA gives UNKNOWN', () => {
  expect(inspect({...evidence, sha:'a'.repeat(39)}, expected)).toBe('UNKNOWN');
});

it('invalid schema gives UNKNOWN', () => {
  const raw = { ...evidence, schemaVersion:2 };
  expect(inspect(raw,expected)).toBe('UNKNOWN');
});

it('missing analysisId gives UNKNOWN', () => {
  const raw = { ...evidence, analysisId:undefined };
  expect(inspect(raw,expected)).toBe('UNKNOWN');
});

it('bad URL gives UNKNOWN', () => {
  const raw = { ...evidence, runUrl:'https://invalid-domain.example/runs/99' };
  expect(inspect(raw,expected)).toBe('UNKNOWN');
});

// Test scan failure with gate PASSED returns UNKNOWN
it('scan failure with gate PASSED gives UNKNOWN', () => {
  const raw = { ...evidence, scan:'failure' };
  expect(inspect(raw,expected)).toBe('UNKNOWN');
});

it('scan failure with gate UNKNOWN gives UNKNOWN', () => {
  const raw = { ...evidence, scan:'failure',gate:'UNKNOWN' };
  expect(inspect(raw,expected)).toBe('UNKNOWN');
});

// Test FAILED tests and FAILED gate returns FAILED
it('FAILED tests gives FAILED', () => {
  const raw = { ...evidence, tests:'FAILED',scan:'skipped',gate:'UNKNOWN',analysisId:null };
  expect(inspect(raw,expected)).toBe('FAILED');
});

it('FAILED gate gives FAILED', () => {
  const raw = { ...evidence, gate:'FAILED',scan:'failure' };
  expect(inspect(raw,expected)).toBe('FAILED');
});
