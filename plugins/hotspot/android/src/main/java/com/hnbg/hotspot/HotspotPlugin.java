package com.hnbg.hotspot;

import android.os.Handler;
import android.os.Looper;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Local-network transport for the game: the host phone runs a TCP server and
 * broadcasts a small UDP beacon so the other phones see the room in a list.
 * Nothing leaves the local network.
 */
@CapacitorPlugin(name = "Hotspot")
public class HotspotPlugin extends Plugin {

    private static final int DISCOVERY_PORT = 8765;
    private static final String APP_TAG = "esm-hayawan";

    private ServerSocket server;
    private Socket hostSocket;
    private final List<Socket> clients = Collections.synchronizedList(new ArrayList<Socket>());
    private ExecutorService pool;
    private volatile boolean advertising = false;
    private Thread adThread;
    private final Handler main = new Handler(Looper.getMainLooper());

    private void emitMessage(final String line) {
        main.post(new Runnable() {
            @Override
            public void run() {
                JSObject ret = new JSObject();
                ret.put("data", line);
                notifyListeners("message", ret);
            }
        });
    }

    private void emitPeers() {
        main.post(new Runnable() {
            @Override
            public void run() {
                JSObject ret = new JSObject();
                ret.put("count", clients.size());
                notifyListeners("peers", ret);
            }
        });
    }

    private String localIp() {
        try {
            Enumeration<NetworkInterface> ifs = NetworkInterface.getNetworkInterfaces();
            String fallback = "";
            while (ifs != null && ifs.hasMoreElements()) {
                NetworkInterface ni = ifs.nextElement();
                if (!ni.isUp() || ni.isLoopback()) continue;
                Enumeration<InetAddress> addrs = ni.getInetAddresses();
                while (addrs.hasMoreElements()) {
                    InetAddress a = addrs.nextElement();
                    if (a.isLoopbackAddress()) continue;
                    String h = a.getHostAddress();
                    if (h == null || h.indexOf(':') >= 0) continue;
                    if (h.startsWith("192.168.") || h.startsWith("10.") || h.startsWith("172.")) return h;
                    if (fallback.isEmpty()) fallback = h;
                }
            }
            return fallback;
        } catch (Exception e) {
            return "";
        }
    }

    private void readLoop(final Socket s) {
        try {
            BufferedReader in = new BufferedReader(new InputStreamReader(s.getInputStream(), "UTF-8"));
            String line;
            while ((line = in.readLine()) != null) {
                if (line.length() > 0) emitMessage(line);
            }
        } catch (Exception ignored) {
        } finally {
            clients.remove(s);
            try { s.close(); } catch (Exception ignored) { }
            emitPeers();
        }
    }

    @PluginMethod
    public void startServer(PluginCall call) {
        int want = call.getInt("port", 8765);
        stopAll();
        try {
            ServerSocket ss = null;
            int port = want;
            for (int i = 0; i < 12 && ss == null; i++) {
                try {
                    ss = new ServerSocket(port);
                } catch (Exception e) {
                    port = want + i + 1;
                }
            }
            if (ss == null) {
                call.reject("no free port");
                return;
            }
            server = ss;
            pool = Executors.newCachedThreadPool();
            final ServerSocket srv = ss;
            pool.execute(new Runnable() {
                @Override
                public void run() {
                    while (!srv.isClosed()) {
                        try {
                            final Socket s = srv.accept();
                            clients.add(s);
                            emitPeers();
                            pool.execute(new Runnable() {
                                @Override
                                public void run() { readLoop(s); }
                            });
                        } catch (Exception e) {
                            break;
                        }
                    }
                }
            });
            JSObject ret = new JSObject();
            ret.put("ip", localIp());
            ret.put("port", port);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    @PluginMethod
    public void advertise(PluginCall call) {
        final String room = call.getString("room", "غرفة");
        final int port = call.getInt("port", 8765);
        final int players = call.getInt("players", 1);
        stopAdvertising();
        advertising = true;
        adThread = new Thread(new Runnable() {
            @Override
            public void run() {
                DatagramSocket ds = null;
                try {
                    ds = new DatagramSocket();
                    ds.setBroadcast(true);
                    InetAddress bcast = InetAddress.getByName("255.255.255.255");
                    String ip = localIp();
                    while (advertising) {
                        JSONObject o = new JSONObject();
                        o.put("app", APP_TAG);
                        o.put("room", room);
                        o.put("ip", ip);
                        o.put("port", port);
                        o.put("players", players);
                        byte[] buf = o.toString().getBytes("UTF-8");
                        ds.send(new DatagramPacket(buf, buf.length, bcast, DISCOVERY_PORT));
                        try { Thread.sleep(1000); } catch (InterruptedException e) { break; }
                    }
                } catch (Exception ignored) {
                } finally {
                    if (ds != null) ds.close();
                }
            }
        });
        adThread.start();
        call.resolve();
    }

    @PluginMethod
    public void stopAdvertise(PluginCall call) {
        stopAdvertising();
        call.resolve();
    }

    private void stopAdvertising() {
        advertising = false;
        if (adThread != null) {
            try { adThread.join(400); } catch (Exception ignored) { }
            adThread = null;
        }
    }

    @PluginMethod
    public void discover(PluginCall call) {
        int ms = call.getInt("ms", 4000);
        final Map<String, JSONObject> found = new LinkedHashMap<>();
        DatagramSocket ds = null;
        try {
            ds = new DatagramSocket(null);
            ds.setReuseAddress(true);
            ds.bind(new InetSocketAddress(DISCOVERY_PORT));
            ds.setSoTimeout(300);
            long deadline = System.currentTimeMillis() + Math.max(1000, ms);
            byte[] buf = new byte[2048];
            while (System.currentTimeMillis() < deadline) {
                try {
                    DatagramPacket p = new DatagramPacket(buf, buf.length);
                    ds.receive(p);
                    String text = new String(p.getData(), 0, p.getLength(), "UTF-8");
                    JSONObject o = new JSONObject(text);
                    if (!APP_TAG.equals(o.optString("app"))) continue;
                    String key = o.optString("ip") + ":" + o.optInt("port");
                    if (!found.containsKey(key)) found.put(key, o);
                } catch (Exception ignored) {
                }
            }
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
            return;
        } finally {
            if (ds != null) ds.close();
        }
        JSObject ret = new JSObject();
        org.json.JSONArray arr = new org.json.JSONArray();
        for (JSONObject o : found.values()) arr.put(o);
        ret.put("rooms", arr);
        call.resolve(ret);
    }

    @PluginMethod
    public void connect(PluginCall call) {
        final String ip = call.getString("ip", "127.0.0.1");
        final int port = call.getInt("port", 8765);
        try {
            Socket s = new Socket();
            s.connect(new InetSocketAddress(ip, port), 5000);
            hostSocket = s;
            if (pool == null) pool = Executors.newCachedThreadPool();
            pool.execute(new Runnable() {
                @Override
                public void run() { readLoop(hostSocket); }
            });
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    @PluginMethod
    public void send(PluginCall call) {
        String data = call.getString("data", "");
        int sent = 0;
        try {
            if (hostSocket != null && hostSocket.isConnected()) {
                OutputStream out = hostSocket.getOutputStream();
                out.write((data + "\n").getBytes("UTF-8"));
                out.flush();
                sent = 1;
            }
            synchronized (clients) {
                List<Socket> copy = new ArrayList<Socket>(clients);
                for (Socket s : copy) {
                    try {
                        OutputStream out = s.getOutputStream();
                        out.write((data + "\n").getBytes("UTF-8"));
                        out.flush();
                        sent++;
                    } catch (Exception e) {
                        clients.remove(s);
                    }
                }
            }
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
            return;
        }
        JSObject ret = new JSObject();
        ret.put("sent", sent);
        call.resolve(ret);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        stopAll();
        call.resolve();
    }

    private void stopAll() {
        stopAdvertising();
        synchronized (clients) {
            for (Socket s : new ArrayList<Socket>(clients)) {
                try { s.close(); } catch (Exception ignored) { }
            }
            clients.clear();
        }
        if (hostSocket != null) {
            try { hostSocket.close(); } catch (Exception ignored) { }
            hostSocket = null;
        }
        if (server != null) {
            try { server.close(); } catch (Exception ignored) { }
            server = null;
        }
        if (pool != null) {
            pool.shutdownNow();
            pool = null;
        }
        emitPeers();
    }

    @Override
    protected void handleOnDestroy() {
        stopAll();
        super.handleOnDestroy();
    }
}
