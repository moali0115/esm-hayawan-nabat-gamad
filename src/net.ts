// طبقة الشبكة: بلجن Hotspot على الأندرويد، وقناة محلية في المتصفح للتجربة على نفس الجهاز.
export type Msg = { t: string; [k: string]: any };
type Handler = (m: Msg) => void;

const plugin = (): any => (window as any).Capacitor?.Plugins?.Hotspot ?? null;
export const inApp = () => !!plugin();

class NetLink {
    mode: 'host' | 'client' | null = null;
    ip = '';
    port = 8765;
    room = '';
    myId = '';
    myName = 'لاعب';
    peers = 0;
    private handlers = new Set<Handler>();
    private ch: BroadcastChannel | null = null;
    private wired = false;

    on(h: Handler) {
        this.handlers.add(h);
        return () => {
            this.handlers.delete(h);
        };
    }
    private fire(m: Msg) {
        this.handlers.forEach((h) => h(m));
    }
    private ingest(raw: string) {
        if (!raw) return;
        try {
            const m = JSON.parse(raw);
            if (m && typeof m.t === 'string') this.fire(m);
        } catch {
            /* ignore */
        }
    }

    private wire() {
        if (this.wired) return;
        this.wired = true;
        const p = plugin();
        if (p) {
            p.addListener('message', (ev: any) => this.ingest(String(ev?.data || '')));
            p.addListener('peers', (ev: any) => {
                this.peers = Number(ev?.count || 0);
            });
            return;
        }
        if (typeof BroadcastChannel !== 'undefined') {
            this.ch = new BroadcastChannel('esm-hayawan-net');
            this.ch.onmessage = (ev: any) => {
                const d = ev?.data || {};
                if (this.mode === 'host' && d.to === 'host') this.ingest(String(d.data || ''));
                if (this.mode === 'client' && d.to === 'all') this.ingest(String(d.data || ''));
            };
        }
    }

    async host(room: string, port = 8765) {
        this.wire();
        this.mode = 'host';
        this.room = room;
        this.port = port;
        const p = plugin();
        if (p) {
            const r = await p.startServer({ port });
            this.ip = String(r?.ip || '');
            this.port = Number(r?.port || port);
            await p.advertise({ room, port: this.port, players: 1 });
        }
        return { ip: this.ip, port: this.port };
    }

    async join(ip: string, port: number) {
        this.wire();
        this.mode = 'client';
        const p = plugin();
        if (p) await p.connect({ ip, port });
        return true;
    }

    async discover(ms = 4000): Promise<{ room: string; ip: string; port: number; players: number }[]> {
        const p = plugin();
        if (!p) return [];
        const r = await p.discover({ ms });
        const rooms = Array.isArray(r?.rooms) ? r.rooms : [];
        return rooms.map((x: any) => ({ room: String(x.room || 'غرفة'), ip: String(x.ip || ''), port: Number(x.port || 8765), players: Number(x.players || 1) }));
    }

    async send(m: Msg) {
        const data = JSON.stringify(m);
        const p = plugin();
        if (p) {
            try {
                await p.send({ data });
            } catch {
                /* ignore */
            }
            return;
        }
        if (this.ch) this.ch.postMessage({ to: this.mode === 'host' ? 'all' : 'host', data });
    }

    stop() {
        const p = plugin();
        if (p) {
            try {
                p.stop();
            } catch {
                /* ignore */
            }
        }
        if (this.ch) {
            try {
                this.ch.close();
            } catch {
                /* ignore */
            }
            this.ch = null;
        }
        this.wired = false;
        this.mode = null;
        this.room = '';
        this.myId = '';
        this.peers = 0;
    }
}

export const net = new NetLink();
