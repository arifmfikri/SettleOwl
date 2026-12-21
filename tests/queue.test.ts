import { it, expect } from 'vitest';
import { serial } from '../src/providers/queue.js';

it('serializes inference in FIFO order and recovers after rejection', async () => {
  const order: number[] = [];
  let active = 0;
  let peak = 0;

  const jobs = [1, 2, 3].map(id =>
    serial(async () => {
      order.push(id);
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 10));
      active--;
      if (id === 2) throw new Error();
      return id;
    })
  );

  const results = await Promise.allSettled(jobs);

  expect(peak).toBe(1);
  expect(active).toBe(0);
  expect(order).toEqual([1, 2, 3]);
  expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
});
