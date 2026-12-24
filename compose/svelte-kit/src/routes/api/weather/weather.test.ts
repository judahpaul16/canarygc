import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './+server';

type Handler = (event: { url: URL; request: Request }) => Promise<Response>;
const get = GET as unknown as Handler;

const fetchMock = vi.fn();

const metar = (over: object = {}) => ({
  icaoId: 'KATL', obsTime: 1798125600, visib: 3, cover: 'OVC', clouds: [{ cover: 'OVC', base: 700 }],
  fltCat: 'IFR', lat: 33.63, lon: -84.44, name: 'Atlanta', rawOb: 'METAR KATL', ...over
});
const model = { current: { temperature_2m: 4.3, visibility: 20400 } };
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const noContent = () => new Response(null, { status: 204 });

function route(handlers: { metar: () => Response; taf: () => Response; model: () => Response }) {
  fetchMock.mockImplementation(async (input: string) => {
    if (input.includes('/metar?')) return handlers.metar();
    if (input.includes('/taf?')) return handlers.taf();
    return handlers.model();
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

async function requestUncachedPosition(lat: number, lon: number) {
  const url = new URL(`http://localhost/api/weather?lat=${lat}&lon=${lon}`);
  return (await get({ url, request: new Request(url) })).json();
}

describe('GET /api/weather', () => {
  it('rejects a missing or out-of-range position without calling out', async () => {
    for (const query of ['', '?lat=abc&lon=1', '?lat=91&lon=0']) {
      const url = new URL(`http://localhost/api/weather${query}`);
      expect((await get({ url, request: new Request(url) })).status).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the other sections when one source fails', async () => {
    route({
      metar: () => ok([metar()]),
      taf: () => new Response('<html>504</html>', { status: 504 }),
      model: () => ok(model)
    });
    const body = await requestUncachedPosition(33.7, -84.4);
    expect(body.metars[0]).toMatchObject({ station: 'KATL', ceiling: 700, visibilitySm: '3', category: 'IFR' });
    expect(body.taf).toBe('failed');
    expect(body.model.visibilityM).toBe(20400);
  });

  it('asks again when the first station request hangs', async () => {
    let metarCalls = 0;
    fetchMock.mockImplementation((input: string) => {
      if (input.includes('/metar?')) return ++metarCalls === 1 ? new Promise(() => {}) : Promise.resolve(ok([metar()]));
      return Promise.resolve(input.includes('/taf?') ? noContent() : ok(model));
    });
    expect((await requestUncachedPosition(35.5, -90.5)).metars[0].station).toBe('KATL');
    expect(metarCalls).toBe(2);
  });

  it('widens the search once, then reports no stations', async () => {
    route({ metar: noContent, taf: noContent, model: () => ok(model) });
    const body = await requestUncachedPosition(30.2, -39.8);
    expect(body.metars).toEqual([]);
    expect(body.taf).toBe('none');
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes('/metar?'))).toHaveLength(2);
  });

  it('returns at most five stations and serves small moves from the cache', async () => {
    route({
      metar: () => ok(Array.from({ length: 8 }, (_, i) => metar({ icaoId: `K00${i}` }))),
      taf: noContent,
      model: () => ok(model)
    });
    expect((await requestUncachedPosition(40.001, -100.001)).metars).toHaveLength(5);
    const calls = fetchMock.mock.calls.length;
    await requestUncachedPosition(40.002, -100.002);
    expect(fetchMock.mock.calls.length).toBe(calls);
  });
});
