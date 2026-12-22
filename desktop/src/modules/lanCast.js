/**
 * MiaMusica Desktop — Local Network Speaker Discovery & Casting (DLNA / UPnP / Sonos)
 * Scans the LAN via SSDP multicast (impossible from a web browser!) and casts audio streams.
 */

const dgram = require('dgram');

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function fetchDeviceInfo(locationUrl) {
  try {
    const res = await fetch(locationUrl, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return null;
    const xml = await res.text();
    const nameMatch = xml.match(/<friendlyName>([^<]+)<\/friendlyName>/i);
    const modelMatch = xml.match(/<modelName>([^<]+)<\/modelName>/i);
    const avtBlock = xml.match(/<serviceType>[^<]*AVTransport:1<\/serviceType>[\s\S]*?<controlURL>([^<]+)<\/controlURL>/i);
    if (!avtBlock) return null;

    const base = new URL(locationUrl);
    const controlUrl = new URL(avtBlock[1].trim(), base).toString();
    return {
      id: locationUrl,
      name: (nameMatch ? nameMatch[1] : base.hostname).trim(),
      model: (modelMatch ? modelMatch[1] : 'UPnP / DLNA Speaker').trim(),
      host: base.hostname,
      controlUrl,
    };
  } catch {
    return null;
  }
}

async function discoverLanSpeakers(timeoutMs = 2500) {
  return new Promise((resolve) => {
    const locations = new Set();
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });

    const finish = async () => {
      try { socket.close(); } catch { /* ignore */ }
      const devices = [];
      const seenControl = new Set();
      for (const loc of locations) {
        const info = await fetchDeviceInfo(loc);
        if (info && !seenControl.has(info.controlUrl)) {
          seenControl.add(info.controlUrl);
          devices.push(info);
        }
      }
      resolve(devices);
    };

    socket.on('error', () => finish());
    socket.on('message', (msg) => {
      const text = msg.toString();
      const locMatch = text.match(/LOCATION:\s*(http[^\r\n]+)/i);
      if (locMatch) {
        locations.add(locMatch[1].trim());
      }
    });

    socket.bind(() => {
      const query = Buffer.from(
        [
          'M-SEARCH * HTTP/1.1',
          'HOST: 239.255.255.250:1900',
          'MAN: "ssdp:discover"',
          'MX: 2',
          'ST: urn:schemas-upnp-org:device:MediaRenderer:1',
          '',
          '',
        ].join('\r\n')
      );
      try {
        socket.send(query, 0, query.length, 1900, '239.255.255.250');
      } catch {
        // ignore
      }
    });

    setTimeout(finish, timeoutMs);
  });
}

function isPrivateLanControlUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ''));
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = (parsed.hostname || '').trim();
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    if (!m) return false;
    const [a, b] = [Number(m[1]), Number(m[2])];
    return (
      a === 10 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254)
    );
  } catch {
    return false;
  }
}

async function castUrlToSpeaker({ controlUrl, streamUrl, title = 'MiaMusica', artist = '' }) {
  if (!controlUrl || !streamUrl) {
    return { ok: false, error: 'Lautsprecher oder Stream-URL fehlt.' };
  }
  if (!isPrivateLanControlUrl(controlUrl)) {
    return { ok: false, error: 'Ungültige Lautsprecher-Adresse (nur lokales LAN erlaubt).' };
  }
  const didl = `<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"><item id="0" parentID="-1" restricted="1"><dc:title>${escapeXml(title)}</dc:title><upnp:artist>${escapeXml(artist)}</upnp:artist><upnp:class>object.item.audioItem.musicTrack</upnp:class><res protocolInfo="http-get:*:audio/mpeg:*">${escapeXml(streamUrl)}</res></item></DIDL-Lite>`;

  const setUriBody = `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
  <s:Body>
    <u:SetAVTransportURI xmlns:u="urn:schemas-upnp-org:service:AVTransport:1">
      <InstanceID>0</InstanceID>
      <CurrentURI>${escapeXml(streamUrl)}</CurrentURI>
      <CurrentURIMetaData>${escapeXml(didl)}</CurrentURIMetaData>
    </u:SetAVTransportURI>
  </s:Body>
</s:Envelope>`;

  const playBody = `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
  <s:Body>
    <u:Play xmlns:u="urn:schemas-upnp-org:service:AVTransport:1">
      <InstanceID>0</InstanceID>
      <Speed>1</Speed>
    </u:Play>
  </s:Body>
</s:Envelope>`;

  try {
    const r1 = await fetch(controlUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset="utf-8"',
        SOAPAction: '"urn:schemas-upnp-org:service:AVTransport:1#SetAVTransportURI"',
      },
      body: setUriBody,
      signal: AbortSignal.timeout(5000),
    });
    if (!r1.ok) return { ok: false, error: `SetAVTransportURI HTTP ${r1.status}` };

    const r2 = await fetch(controlUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset="utf-8"',
        SOAPAction: '"urn:schemas-upnp-org:service:AVTransport:1#Play"',
      },
      body: playBody,
      signal: AbortSignal.timeout(5000),
    });
    if (!r2.ok) return { ok: false, error: `Play HTTP ${r2.status}` };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: `Casting fehlgeschlagen: ${err.message}` };
  }
}

module.exports = {
  discoverLanSpeakers,
  castUrlToSpeaker,
};
