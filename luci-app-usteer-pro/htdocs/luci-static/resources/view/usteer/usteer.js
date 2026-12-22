'use strict';
'require view';
'require rpc';
'require poll';
'require fs';
'require dom';
'require ui';
'require form';
'require uci';
'require network';
'require tools.widgets as widgets';

let Hosts, Remotehosts, Remoteinfo, Localinfo, Clients, WifiNetworks, Initscript;

const dns_cache = [];
const hostapdClientData = [];

function getHostLabel(addr) {
	const hostInfo = Remotehosts && typeof Remotehosts === 'object' && Remotehosts[addr]
		? Remotehosts[addr]['host_info'] : null;

	if (hostInfo && typeof hostInfo['hostname'] === 'string' && hostInfo['hostname'].length)
		return hostInfo['hostname'];

	if (typeof dns_cache[addr] === 'string' && dns_cache[addr].length)
		return dns_cache[addr];

	return addr;
}

function SplitWlan(wlan) {
	let wlansplit = [];
	if (typeof wlan.split('#')[1] !== 'undefined') {
		wlansplit=wlan.split('#');
		wlansplit[0]=getHostLabel(wlansplit[0]);
	} else {
		wlansplit[0]=_('This AP'); 
		wlansplit[1]=wlan; 
	}
	return wlansplit;
}


function collectHearingClient(client_table_entries, mac) {
	if (typeof Clients[mac] !== 'undefined') {
		for (let wlanc in Clients[mac]) {
			let SSID = '';
			let freq = 0;
			if (typeof Localinfo[wlanc] !== 'undefined') {
				SSID = Localinfo[wlanc]['ssid'];
				freq = Localinfo[wlanc]['freq'];
			}
			if (typeof Remoteinfo[wlanc] !== 'undefined') {
				SSID = Remoteinfo[wlanc]['ssid'];
				freq = Remoteinfo[wlanc]['freq'];
			}
			const wlansplit=SplitWlan(wlanc);
			client_table_entries.push([
				'<nobr>' + '%h'.format(wlansplit[0]) + '</nobr>',
				'<nobr>' + '%h'.format(wlansplit[1]) + '</nobr>',
				'%h'.format(SSID),
				'%h'.format(freq),
				Clients[mac][wlanc]['connected'] === true ? 'Yes' : 'No',
				typeof Clients[mac][wlanc]['signal'] !== 'undefined' ? '%h'.format(Clients[mac][wlanc]['signal']) : ''
			]);
		}
	}
}

const HearingMap = form.DummyValue.extend({
	renderWidget() {
		const body = E([
			E('h3', _('Hearing map')),
			E('div', _('Refresh page to get new mac addresses to show up'))
		]);
		for (let mac in Clients) {
			let maciphost = '';
			maciphost = '%h'.format(mac);
			const macUp = mac.toUpperCase();
			const macn = macUp.replace(/:/g,'');
			if (typeof Hosts[macUp] !== 'undefined') {
				if ((String(Hosts[macUp]['ipaddrs'][0]).length > 0) && (typeof Hosts[macUp]['ipaddrs'][0] !== 'undefined'))
					maciphost += '\u2003' + Hosts[macUp]['ipaddrs'];
				if ((String(Hosts[macUp]['name']).length > 0) && (typeof Hosts[macUp]['name'] !== 'undefined'))
					maciphost += '\u2003%h'.format(Hosts[macUp]['name']);
			}
			body.appendChild(
				E('h4', maciphost)
			);
			const client_table = E('table', {'class': 'table cbi-section-table','id':'client_table'+macn}, [
				E('tr', {'class': 'tr table-titles'}, [
					E('th', {'class': 'th'}, _('AP','Name or IP address of access point')),
					E('th', {'class': 'th'}, _('Interface name','interface name in usteer overview')),
					E('th', {'class': 'th', 'style': 'width:25%'}, _('SSID')),
					E('th', {'class': 'th', 'style': 'width:15%'}, _('Frequency','BSS operating frequency in usteer overview')),
					E('th', {'class': 'th', 'style': 'width:15%'}, _('Connected','Connection state in usteer overview')),
					E('th', {'class': 'th', 'style': 'width:15%'}, _('Signal','Signal strength reported by wireless station in usteer overview'))
				])
			]);
			const client_table_entries = [];
			collectHearingClient(client_table_entries, mac);
			cbi_update_table(client_table, client_table_entries, E('em', _('No data')));
			body.appendChild(client_table);
		}
		return E('div', {'class': 'cbi-section cbi-tblsection'}, [body]);
	}
});




function collectWlanAPInfoEntries(connectioninfo_table_entries, wlanAPInfos) {
	for (let wlan in wlanAPInfos) {
		const wlansplit=SplitWlan(wlan);
		connectioninfo_table_entries.push([
			'<nobr>' + '%h'.format(wlansplit[0]) + '</nobr>',
			'<nobr>' + '%h'.format(wlansplit[1]) + '</nobr>',
			'%h'.format(wlanAPInfos[wlan]['bssid']),
			'%h'.format(wlanAPInfos[wlan]['ssid']),
			'%h'.format(wlanAPInfos[wlan]['freq']),
			'%h'.format(wlanAPInfos[wlan]['n_assoc']),
			'%h'.format(wlanAPInfos[wlan]['noise']),
			'%h'.format(wlanAPInfos[wlan]['load']),
			'%h'.format(wlanAPInfos[wlan]['max_assoc']),
			typeof wlanAPInfos[wlan]['roam_events']['source'] !== 'undefined' ? '%h'.format(wlanAPInfos[wlan]['roam_events']['source']) : '',
			typeof wlanAPInfos[wlan]['roam_events']['target'] !== 'undefined' ? '%h'.format(wlanAPInfos[wlan]['roam_events']['target']) : ''
		]);
	}
};


const RSN_CIPHER_MAP = {
    "00-0f-ac-0": _("Use group cipher"),
    "00-0f-ac-1": "WEP-40",
    "00-0f-ac-2": "TKIP",
    "00-0f-ac-3": _("Reserved"),
    "00-0f-ac-4": "AES-CCMP-128",
    "00-0f-ac-5": "WEP-104",
    "00-0f-ac-6": "BIP-CMAC-128",
    "00-0f-ac-7": _("Group addressed traffic not allowed"),
    "00-0f-ac-8": "AES-GCMP-128",
    "00-0f-ac-9": "AES-GCMP-256",
    "00-0f-ac-10": "AES-CCMP-256",
    "00-0f-ac-11": "BIP-GMAC-128",
    "00-0f-ac-12": "BIP-GMAC-256",
    "00-0f-ac-13": "BIP-CMAC-256",
};

const RSN_AKM_MAP = {
    "00-0f-ac-1": "802.1X",
    "00-0f-ac-2": "PSK",
    "00-0f-ac-3": "FT 802.1X",
    "00-0f-ac-4": "FT PSK",
    "00-0f-ac-5": "WPA2 Enterprise SHA-256",
    "00-0f-ac-6": "WPA2 PSK SHA-256",
    "00-0f-ac-7": "TDLS",
    "00-0f-ac-8": "SAE",
    "00-0f-ac-9": "FT SAE",
    "00-0f-ac-10": _("AP PeerKey"),
    "00-0f-ac-11": "Suite B 192-bit",
    "00-0f-ac-12": "Suite B 192-bit FT",
    "00-0f-ac-13": "FILS SHA-256",
    "00-0f-ac-14": "FILS SHA-384",
    "00-0f-ac-15": "FILS FT SHA-256",
    "00-0f-ac-16": "FILS FT SHA-384",
    "00-0f-ac-17": "OWE",
    "00-0f-ac-18": "FT OWE",
};

function translateCipher(value) {
	if (!value) return ""; 
	return RSN_CIPHER_MAP[value] ?? _("Unrecognized cipher code")+": "+value;
}

function translateAkm(value) { 
	if (!value) return _("Install hostapd_cli for AKM and cipher info"); 
	return RSN_AKM_MAP[value] ?? _("Unknown AKM")+": "+value;
}

function tooltip(mac, IP, hostname, wlan) {
	const body= E([]);
	body.appendChild(E('div', '%h'.format(mac)));
	if (typeof IP !== 'undefined') {
		for (let IPaddr in IP['ipaddrs']) body.appendChild(E('div', '%h'.format(IP['ipaddrs'][IPaddr])));
		for (let IPaddr in IP['ip6addrs']) body.appendChild(E('div', '%h'.format(IP['ip6addrs'][IPaddr])));;
	}
	if (hostname !== '') {
		body.appendChild(E('div', '%h'.format(hostname)));
	}
	if (wlan==_('This AP')) {
		body.appendChild(E('div', 
		           '%h '.format(translateAkm(hostapdClientData[mac.toUpperCase()]?.AKMSuiteSelector))+
				   '%h'.format(translateCipher(hostapdClientData[mac.toUpperCase()]?.dot11RSNAStatsSelectedPairwiseCipher))
		));
	}
	return body;
}

function collectWlanAPInfos(compactconnectioninfo_table_entries, wlanAPInfos) {
	for (let wlan in wlanAPInfos) {
		const hostl = E([]);
		const wlansplit=SplitWlan(wlan);
		for (let mac in Clients) {
			if (typeof Clients[mac] !== 'undefined')
				if (typeof Clients[mac][wlan] !== 'undefined')
					if (String(Clients[mac][wlan]['connected']).valueOf() === 'true') {
						let foundname = mac;
						let IP = '';
						let hostname = '';
						const macUp = mac.toUpperCase();
						if (typeof Hosts[macUp] !== 'undefined') {
							if ((typeof Hosts[macUp]['ipaddrs'][0] !== 'undefined') && (String(Hosts[macUp]['ipaddrs'][0]).length > 0)) {
								IP = Hosts[macUp]['ipaddrs'][0];
								foundname = IP;
							}
							if ((typeof Hosts[macUp]['name'] !== 'undefined') && (String(Hosts[macUp]['name']).length > 0)) {
								hostname =  Hosts[macUp]['name'];
								foundname = hostname;
							}
						}
						hostl.appendChild(
							E('span', { 'class': 'cbi-tooltip-container' }, [
								'%h\u2003'.format(foundname),
								E('div', { 'class': 'cbi-tooltip' }, tooltip(mac, Hosts[macUp], hostname, wlansplit[0]))
							])
						);
					}
		}
		compactconnectioninfo_table_entries.push([
			'<nobr>' + '%h'.format(wlansplit[0]) + '</nobr>',
			'<nobr>' + '%h'.format(wlansplit[1]) + '</nobr>',
			'%h'.format(wlanAPInfos[wlan]['ssid']),
			'%h'.format(wlanAPInfos[wlan]['freq']),
			'%h'.format(wlanAPInfos[wlan]['load']),
			'%h'.format(wlanAPInfos[wlan]['n_assoc']),
			hostl
		]);
	}
};

const callNetworkRrdnsLookup = rpc.declare({
	object: 'network.rrdns',
	method: 'lookup',
	params: [ 'addrs', 'timeout', 'limit' ],
	expect: { '': {} }
});


function collectRemoteHosts (remotehosttableentries,Remotehosts) {
	const getUndefinedDnsCacheIPs = (Remotehosts, dns_cache) =>
		Object.keys(Remotehosts).filter(IPaddr => {
			const hostInfo = Remotehosts[IPaddr]['host_info'];
			if (hostInfo && typeof hostInfo['hostname'] === 'string' && hostInfo['hostname'].length)
				return false;

			return !dns_cache.hasOwnProperty(IPaddr);
		});

	const ipAddrs = getUndefinedDnsCacheIPs(Remotehosts, dns_cache);

	if (ipAddrs.length > 0) {
		L.resolveDefault(callNetworkRrdnsLookup(ipAddrs, 1000, 1000), {}).then(function(replies) {
			for (let address of ipAddrs) {
				if (!address)
					continue;
				if (replies[address]) {
					dns_cache[address] = replies[address];
					continue;
				}

				const host = Hosts && typeof Hosts === 'object'
					? Object.values(Hosts).find(function(hint) {
						const addrs = [].concat(hint['ipaddrs'] || [], hint['ip6addrs'] || []);
						return addrs.includes(address);
					})
					: null;

				if (host && typeof host['name'] === 'string' && host['name'].length)
					dns_cache[address] = host['name'];
			}
		});
	}

	for (let IPaddr in Remotehosts) {
		remotehosttableentries.push([IPaddr,'%h'.format(getHostLabel(IPaddr)),'%h'.format(Remotehosts[IPaddr]['id'])]);
	}
}


const Clientinfooverview = form.DummyValue.extend({
	renderWidget() {
		const body = E([
			E('h3', _('Remote hosts'))
		]);
		const remotehost_table = E('table', {'class': 'table cbi-section-table', 'id': 'remotehost_table'}, [
			E('tr', {'class': 'tr table-titles'}, [
				E('th', {'class': 'th'}, _('IP address')),
				E('th', {'class': 'th'}, _('Hostname')),
				E('th', {'class': 'th'}, _('Identifier'))
			])
		]);
		const remotehosttableentries = [];
		collectRemoteHosts(remotehosttableentries,Remotehosts);
		cbi_update_table(remotehost_table, remotehosttableentries, E('em', _('No data')));
		body.appendChild(remotehost_table);
		body.appendChild(
			E('h3', _('Client list'))
		);
		const connectioninfo_table = E('table', {'class': 'table cbi-section-table', 'id': 'connectioninfo_table'}, [
			E('tr', {'class': 'tr table-titles'}, [
				E('th', {'class': 'th'}, _('AP','Name or IP address of access point')),
				E('th', {'class': 'th'}, _('Interface name','interface name in usteer overview')),
				E('th', {'class': 'th'}, _('BSSID')),
				E('th', {'class': 'th'}, _('SSID')),
				E('th', {'class': 'th'}, _('Frequency','BSS operating frequency in usteer overview')),
				E('th', {'class': 'th'}, _('N','Number of associated clients in usteer overview')),
				E('th', {'class': 'th'}, _('Noise','Channel noise in usteer overview')),
				E('th', {'class': 'th'}, _('Load','Channel load in usteer overview')),
				E('th', {'class': 'th'}, _('Max assoc','Max associated clients in usteer overview')),
				E('th', {'class': 'th'}, _('Roam src','Roam source in usteer overview')),
				E('th', {'class': 'th'}, _('Roam tgt','Roam target in usteer overview'))
			])
		]);
		const connectioninfo_table_entries = [];
		collectWlanAPInfoEntries(connectioninfo_table_entries, Localinfo);
		collectWlanAPInfoEntries(connectioninfo_table_entries, Remoteinfo);

		cbi_update_table(connectioninfo_table, connectioninfo_table_entries, E('em', _('No data')));
		body.appendChild(connectioninfo_table);
		const compactconnectioninfo_table = E('table', {'class': 'table cbi-section-table','id': 'compactconnectioninfo_table'}, [
			E('tr', {'class': 'tr table-titles'}, [
				E('th', {'class': 'th'}, _('AP','Name or IP address of access point')),
				E('th', {'class': 'th'}, _('Interface name','interface name in usteer overview')),
				E('th', {'class': 'th'}, _('SSID')),
				E('th', {'class': 'th'}, _('Frequency', 'BSS operating frequency in usteer overview')),
				E('th', {'class': 'th'}, _('Load', 'Channel load in usteer overview')),
				E('th', {'class': 'th'}, _('N', 'Number of associated clients in usteer overview')),
				E('th', {'class': 'th'}, _('Host', 'host hint in usteer overview'))
			])
		]);
		const compactconnectioninfo_table_entries = [];
		collectWlanAPInfos(compactconnectioninfo_table_entries, Localinfo);
		collectWlanAPInfos(compactconnectioninfo_table_entries, Remoteinfo);
		cbi_update_table(compactconnectioninfo_table, compactconnectioninfo_table_entries, E('em', _('No data')));
		body.appendChild(compactconnectioninfo_table);
		return E('div', {'class': 'cbi-section cbi-tblsection'}, [body]);
	}
});

const Settingstitle = form.DummyValue.extend({
	renderWidget() {
		const body = E([
			E('h3', _('Settings')),
			E('div',
				_('The first four options below are mandatory.') + ' ' +
				_('Also be sure to enable rrm reports, 80211kv, etc.') + ' ' +
				_('See <a %s>documentation</a>').format('href="https://openwrt.org/docs/guide-user/network/wifi/usteer"')
			),
		]);
		return E('div', [body]);
	}
});

const USTEER_DEFAULTS = {
	roam_scan_snr: '-65',
	roam_trigger_snr: '0',
	roam_trigger_interval: '30000',
	signal_diff_threshold: '8',
	aggressiveness: '3',
	roam_scan_interval: '20000',
	roam_scan_tries: '3',
	roam_kick_delay: '10000',
	steer_reject_timeout: '60000',
	band_steering_interval: '30000',
	band_steering_min_snr: '-60',
	band_steering_signal_threshold: '5',
	load_balancing_threshold: '0',
	band_steering_threshold: '5',
	load_kick_enabled: '0',
	load_kick_threshold: '75',
	load_kick_delay: '10000',
	load_kick_min_clients: '10',
	min_snr: '0',
	min_connect_snr: '0',
	min_snr_kick_delay: '5000',
	assoc_steering: '0',
	probe_steering: '0'
};

function profileFeature(enabled, text) {
	return { enabled: enabled, text: text };
}

function makeProfile(id, title, description, values, features) {
	return {
		id: id,
		title: title,
		description: description,
		values: Object.assign({}, USTEER_DEFAULTS, values),
		features: features
	};
}

const USTEER_PROFILES = [
	makeProfile('standard', _('Standard roaming'),
		_('Upstream usteer-ng defaults. A balanced starting point for typical multi-AP homes and small offices.'),
		{},
		[
			profileFeature(true, _('Balanced AP-to-AP steering (scan at -65 dBm, 8 dB difference)')),
			profileFeature(true, _('BSS transition with disassociation imminent and timer (aggressiveness 3)')),
			profileFeature(true, _('2.4 → 5 GHz band steering every 30 s down to -60 dBm')),
			profileFeature(true, _('60 s cooldown after a client rejects steering')),
			profileFeature(false, _('Load balancing between APs (disabled)')),
			profileFeature(false, _('Minimum-signal kicks (disabled)')),
			profileFeature(false, _('Association or probe-request steering (disabled)'))
		]),
	makeProfile('fast', _('Fast roaming (moving clients)'),
		_('Prioritizes quick handoffs for moving clients such as phones in cars, warehouse scanners or handhelds. Expect more frequent steering requests and stronger signal kicks.'),
		{
			roam_scan_snr: '-60',
			roam_trigger_snr: '-68',
			roam_trigger_interval: '10000',
			signal_diff_threshold: '4',
			aggressiveness: '4',
			roam_scan_interval: '5000',
			roam_scan_tries: '2',
			roam_kick_delay: '3000',
			steer_reject_timeout: '30000',
			band_steering_interval: '15000',
			band_steering_min_snr: '-65',
			band_steering_signal_threshold: '3',
			min_snr: '-78',
			min_snr_kick_delay: '2000'
		},
		[
			profileFeature(true, _('Fast AP-to-AP steering (scan at -60 dBm, 4 dB difference)')),
			profileFeature(true, _('Scans every 5 s and forced roam trigger below -68 dBm')),
			profileFeature(true, _('Forced disassociation after a short timer (aggressiveness 4)')),
			profileFeature(true, _('Fast 2.4 → 5 GHz band steering every 15 s down to -65 dBm')),
			profileFeature(true, _('Minimum-signal kick after 2 s below -78 dBm')),
			profileFeature(false, _('Load balancing between APs (disabled)')),
			profileFeature(false, _('Association or probe-request steering (disabled)'))
		]),
	makeProfile('long_range', _('Long range / far routers'),
		_('For large sites or widely spaced APs where clients spend time far from an access point. Lower thresholds and longer delays keep clients connected until roaming is clearly worthwhile.'),
		{
			roam_scan_snr: '-72',
			roam_trigger_snr: '-82',
			roam_trigger_interval: '45000',
			signal_diff_threshold: '10',
			aggressiveness: '2',
			roam_scan_interval: '30000',
			roam_kick_delay: '15000',
			steer_reject_timeout: '120000',
			band_steering_interval: '60000',
			band_steering_min_snr: '-55',
			band_steering_signal_threshold: '8',
			min_snr: '-85',
			min_snr_kick_delay: '10000'
		},
		[
			profileFeature(true, _('Late AP-to-AP steering (scan at -72 dBm, 10 dB difference)')),
			profileFeature(true, _('Forced roam trigger below -82 dBm')),
			profileFeature(true, _('Patient steering with a 30 s scan interval (aggressiveness 2)')),
			profileFeature(true, _('Long 120 s cooldown after client rejection')),
			profileFeature(true, _('Minimum-signal kick after 10 s below -85 dBm')),
			profileFeature(true, _('Cautious 2.4 → 5 GHz band steering every 60 s down to -55 dBm')),
			profileFeature(false, _('Load balancing between APs (disabled)')),
			profileFeature(false, _('Association or probe-request steering (disabled)'))
		]),
	makeProfile('high_density', _('High-density / crowded venues'),
		_('For offices, schools, event spaces and other sites with many nearby APs. Spreads clients more actively across APs and bands and uses load-based kicks under congestion.'),
		{
			roam_trigger_snr: '-72',
			roam_trigger_interval: '20000',
			roam_scan_interval: '15000',
			roam_kick_delay: '8000',
			steer_reject_timeout: '45000',
			band_steering_interval: '20000',
			band_steering_min_snr: '-62',
			band_steering_signal_threshold: '4',
			load_balancing_threshold: '2',
			band_steering_threshold: '3',
			load_kick_enabled: '1',
			load_kick_threshold: '70',
			load_kick_delay: '10000',
			load_kick_min_clients: '8',
			assoc_steering: '1'
		},
		[
			profileFeature(true, _('Balanced AP steering (scan at -65 dBm, 8 dB difference, aggressiveness 3)')),
			profileFeature(true, _('Lighter 2.4 → 5 GHz steering every 20 s down to -62 dBm')),
			profileFeature(true, _('Load balancing between APs (2-station delta between APs)')),
			profileFeature(true, _('Load kicks above 70% channel load with at least 8 clients')),
			profileFeature(true, _('Association steering helps new clients pick an AP')),
			profileFeature(false, _('Minimum-signal kicks (disabled)')),
			profileFeature(false, _('Probe-request steering (disabled)'))
		]),
	makeProfile('prefer_5ghz', _('Prefer 5 GHz when possible'),
		_('Pushes 5 GHz-capable clients toward the 5 GHz band while keeping ordinary AP roaming. Works best with the same SSID on both bands; clients must be seen on 5 GHz first.'),
		{
			roam_trigger_snr: '-72',
			band_steering_interval: '10000',
			band_steering_min_snr: '-68',
			band_steering_signal_threshold: '3',
			assoc_steering: '1'
		},
		[
			profileFeature(true, _('Aggressive 2.4 → 5 GHz band steering every 10 s down to -68 dBm')),
			profileFeature(true, _('Association steering helps new clients choose 5 GHz')),
			profileFeature(true, _('Balanced AP-to-AP roaming (aggressiveness 3, 8 dB difference)')),
			profileFeature(true, _('Forced roam trigger below -72 dBm')),
			profileFeature(false, _('2.4 GHz-only clients are not forced off')),
			profileFeature(false, _('Load balancing and load kicks (disabled)')),
			profileFeature(false, _('Minimum-signal kicks (disabled)'))
		]),
	makeProfile('legacy_iot', _('Legacy / IoT friendly'),
		_('Favor stability for older clients, IoT devices, printers and smart-home gear that may not tolerate aggressive steering or band changes.'),
		{
			roam_scan_snr: '-75',
			roam_trigger_snr: '-82',
			roam_trigger_interval: '60000',
			signal_diff_threshold: '12',
			aggressiveness: '1',
			roam_scan_interval: '30000',
			roam_scan_tries: '2',
			roam_kick_delay: '15000',
			steer_reject_timeout: '120000',
			band_steering_interval: '0'
		},
		[
			profileFeature(true, _('Passive BSS transition requests only (aggressiveness 1)')),
			profileFeature(true, _('Conservative AP steering (scan at -75 dBm, 12 dB difference)')),
			profileFeature(true, _('Slow 30 s scan interval and 120 s rejection cooldown')),
			profileFeature(true, _('No minimum-signal disconnects')),
			profileFeature(false, _('Band steering (disabled)')),
			profileFeature(false, _('Load balancing and load kicks (disabled)')),
			profileFeature(false, _('Association or probe-request steering (disabled)'))
		]),
	makeProfile('single_ap', _('Single AP / monitoring only'),
		_('Disables automatic client steering on a standalone access point while keeping usteer running for status, hearing maps and neighbor monitoring.'),
		{
			roam_scan_snr: '0',
			roam_trigger_snr: '0',
			aggressiveness: '0',
			band_steering_interval: '0',
			band_steering_signal_threshold: '0'
		},
		[
			profileFeature(true, _('Status, hearing map and neighbor monitoring remain available')),
			profileFeature(false, _('Automatic AP-to-AP roaming (aggressiveness 0, scan threshold 0)')),
			profileFeature(false, _('2.4 → 5 GHz band steering (disabled)')),
			profileFeature(false, _('AP load balancing and load kicks (disabled)')),
			profileFeature(false, _('Minimum-signal disconnects (disabled)')),
			profileFeature(false, _('Association or probe-request steering (disabled)'))
		])
];

function profileOptionSupported(option) {
	if (option === 'aggressiveness')
		return !!(Initscript && Initscript.includes('aggressiveness'));
	if (option === 'band_steering_signal_threshold')
		return !!(Initscript && Initscript.includes('band_steering_signal_threshold'));
	return true;
}

function profileEffectiveValue(section_id, option) {
	const value = uci.get('usteer', section_id, option);
	if (value == null || value === '')
		return String(USTEER_DEFAULTS[option] ?? '');
	return String(value);
}

function detectProfile(section_id) {
	for (const profile of USTEER_PROFILES) {
		let matches = true;
		for (const option of Object.keys(USTEER_DEFAULTS)) {
			if (!profileOptionSupported(option))
				continue;
			if (profileEffectiveValue(section_id, option) !== profile.values[option]) {
				matches = false;
				break;
			}
		}
		if (matches)
			return profile.id;
	}
	return '';
}

const ProfileSelector = form.DummyValue.extend({
	renderWidget(section_id) {
		const detected = detectProfile(section_id);
		const optionMap = {};
		for (const child of (this.section.children || [])) {
			if (child.option)
				optionMap[child.option] = child;
		}

		const select = E('select', {
			'class': 'cbi-input-select',
			'id': 'usteer-profile-select',
			'style': 'min-width: 22rem; max-width: 100%;'
		}, [
			E('option', { 'value': '' }, _('Custom / current settings')),
			...USTEER_PROFILES.map(profile => E('option', { 'value': profile.id }, profile.title))
		]);
		select.value = detected || '';

		const applyButton = E('button', {
			'class': 'btn cbi-button cbi-button-action',
			'type': 'button'
		}, _('Apply profile values'));

		const details = E('div', {
			'style': 'margin-top: 12px; padding: 10px 12px; border: 1px solid rgba(127,127,127,0.35); border-radius: 4px; background: var(--background-color-high, rgba(127,127,127,0.08));'
		});

		const notice = E('div', {
			'class': 'alert-message info',
			'role': 'status',
			'style': 'display: none; margin-top: 10px; padding: 8px 10px; border-left: 3px solid #2e7d32;'
		});

		const updateDetails = (profileId) => {
			const profile = USTEER_PROFILES.find(item => item.id === profileId);
			applyButton.disabled = !profile;
			notice.style.display = 'none';

			if (!profile) {
				dom.content(details, [
					E('div', { 'style': 'font-weight: 600; margin-bottom: 4px;' }, _('Custom configuration')),
					E('div', {}, _('The current settings do not match a built-in profile. Select a profile above to preview its settings and values.'))
				]);
				return;
			}

			const isCurrent = detected && detected === profile.id;
			const featureList = E('ul', {
				'style': 'margin: 6px 0 0; padding-left: 0; list-style: none;'
			}, profile.features.map(feature => E('li', {
				'style': 'margin: 3px 0;'
			}, [
				E('span', {
					'aria-hidden': 'true',
					'style': 'font-weight: 700; margin-right: 6px; color: ' + (feature.enabled ? '#2e7d32' : '#c62828') + ';'
				}, feature.enabled ? '✓' : '✗'),
				E('span', {
					'style': feature.enabled ? '' : 'color: var(--text-color-medium, inherit);'
				}, feature.text)
			])));

			dom.content(details, [
				E('div', { 'style': 'font-weight: 600; margin-bottom: 4px;' }, [
					profile.title,
					isCurrent ? E('span', {
						'style': 'font-weight: normal; margin-left: 8px; color: var(--text-color-medium, inherit);'
					}, _('(matches current settings)')) : null
				]),
				E('div', { 'style': 'margin-bottom: 8px;' }, profile.description),
				E('div', { 'style': 'font-weight: 600;' }, _('What this profile does')),
				featureList
			]);
		};

		updateDetails(detected);

		select.addEventListener('change', () => {
			updateDetails(select.value);
		});

		applyButton.addEventListener('click', () => {
			const profile = USTEER_PROFILES.find(item => item.id === select.value);
			if (!profile)
				return;

			const skipped = [];
			for (const option of Object.keys(profile.values)) {
				if (!profileOptionSupported(option)) {
					skipped.push(option);
					continue;
				}

				const field = optionMap[option];
				const widget = field ? field.getUIElement(section_id) : null;
				if (!widget) {
					skipped.push(option);
					continue;
				}

				widget.setValue(String(profile.values[option]));

				const node = widget.node;
				const input = node && (node.matches('input,select,textarea') ? node : node.querySelector('input,select,textarea'));
				if (input) {
					input.dispatchEvent(new Event('input', { bubbles: true }));
					input.dispatchEvent(new Event('change', { bubbles: true }));
				}
			}

			updateDetails(profile.id);
			notice.textContent = _('Profile values loaded into the fields below. Review them and click Save & Apply to activate.');
			if (skipped.length)
				notice.appendChild(document.createTextNode(' ' + _('Some options were not available in this form and were skipped.')));
			notice.style.display = 'block';
		});

		const panel = E('div', {
			'style': 'margin: 8px 0 20px; padding: 14px; border: 1px solid rgba(127,127,127,0.35); border-radius: 6px;'
		}, [
			E('h4', { 'style': 'margin: 0 0 6px;' }, _('Roaming profile')),
			E('div', { 'style': 'margin-bottom: 10px;' },
				_('Choose a tuning preset for your deployment situation. Selecting a profile only previews it; click Apply profile values to fill the steering fields below. Other settings such as network, syslog and SSIDs are never changed.')),
			E('div', { 'style': 'display: flex; flex-wrap: wrap; gap: 8px; align-items: center;' }, [
				select,
				applyButton
			]),
			details,
			notice
		]);

		return panel;
	}
});

let footerdata;
const Settingsfooter = form.DummyValue.extend({
	renderWidget() {
		return E('div', {'style': 'width:100%'}, [footerdata]);
	}
});

function parseAllSta(text) {
    const lines = text.split('\n');
    let currentMac = null;

    for (const raw of lines) {
        const line = raw.trim();
        // Detect MAC address line
        if (/^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i.test(line)) {
            currentMac = line.toUpperCase();
            hostapdClientData[currentMac] = {};
            continue;
        }
        if (currentMac && line.includes('=')) {
            const [key, value] = line.split('=');
            hostapdClientData[currentMac][key] = value;
        }
    }
}

function getCipherAKM() {
	for (const wlan in Localinfo) {		
		fs.stat('/usr/sbin/hostapd_cli').then(stat => {
			if (!stat || stat.type !== 'file') { return; }
			fs.exec_direct('/usr/sbin/hostapd_cli', ['-i', wlan.split('.')[1], 'all_sta'])
				.then(res => { parseAllSta(res); })
				.catch(err => {});
		}).catch (function (){return null;});
	}
}

return view.extend({
	callHostHints: rpc.declare({
		object: 'luci-rpc',
		method: 'getHostHints',
		expect: {'': {}}
	}),
	callGetRemotehosts: rpc.declare({
		object: 'usteer',
		method: 'remote_hosts',
		expect: {'': {}}
	}),
	callGetRemoteinfo: rpc.declare({
		object: 'usteer',
		method: 'remote_info',
		expect: {'': {}}
	}),
	callGetLocalinfo: rpc.declare({
		object: 'usteer',
		method: 'local_info',
		expect: {'': {}}
	}),
	callGetClients: rpc.declare({
		object: 'usteer',
		method: 'get_clients',
		expect: {'': {}}
	}),
	load() {
		return Promise.all([
			rpc.list('usteer'),
			this.callHostHints().catch (function (){return null;}),
			this.callGetRemotehosts().catch (function (){return null;}),
			this.callGetRemoteinfo().catch (function (){return null;}),
			this.callGetLocalinfo().catch (function (){return null;}),
			this.callGetClients().catch (function (){return null;}),
			network.getWifiNetworks().catch (function (){return null;}),
			fs.read('/etc/init.d/usteer').catch (function (){return null;})			
		]);
	},

	poll_status(nodes, data) {
		
		Hosts = data[1];
		Remotehosts = data[2];
		Remoteinfo = data[3];
		Localinfo = data[4];
		Clients = data[5];

		getCipherAKM();	 

		const remotehosttableentries = [];
		collectRemoteHosts(remotehosttableentries,Remotehosts);
		cbi_update_table(nodes.querySelector('#remotehost_table'), remotehosttableentries, E('em', _('No data')));

		const connectioninfo_table_entries = [];
		collectWlanAPInfoEntries(connectioninfo_table_entries, Localinfo);
		collectWlanAPInfoEntries(connectioninfo_table_entries, Remoteinfo);
		cbi_update_table(nodes.querySelector('#connectioninfo_table'), connectioninfo_table_entries, E('em', _('No data')));

		const compactconnectioninfo_table_entries = [];
		collectWlanAPInfos(compactconnectioninfo_table_entries, Localinfo);
		collectWlanAPInfos(compactconnectioninfo_table_entries, Remoteinfo);
		cbi_update_table(nodes.querySelector('#compactconnectioninfo_table'), compactconnectioninfo_table_entries, E('em', _('No data')));
		
		for (let mac in Clients) {
			const macn = mac.toUpperCase().replace(/:/g,'');
			const client_table_entries = [];
			collectHearingClient(client_table_entries, mac);
			cbi_update_table(nodes.querySelector('#client_table'+macn), client_table_entries, E('em', _('No data')));
		}
		return;
	},

	render(data) {
		let m, s, o;

		if (!('usteer' in data[0])) {
			m = new form.Map('usteer', _('Usteer'),
				_('Usteer is not running. Make sure it is installed and running.') +' '+
				_('An incorrect parameter can cause usteer to fail to start up.') +' '+
				_('To start it running try %s').format('<code>/etc/init.d/usteer start</code>')
			);
		}

		else {
			m = new form.Map('usteer', _('Usteer'));
		}

		Hosts = data[1];
		Remotehosts = data[2];
		Remoteinfo = data[3];
		Localinfo = data[4];
		Clients = data[5];
		WifiNetworks = data[6];
		Initscript = data[7];

		getCipherAKM();
		
		s = m.section(form.TypedSection);
		s.anonymous = true;
		s.tab('status', _('Status'));
		s.tab('hearingmap', _('Hearing map'));
		s.tab('settings', _('Settings'));

		if (('usteer' in data[0])) {
			o = s.taboption('status', Clientinfooverview);
			o.readonly = true;

			o = s.taboption('hearingmap', HearingMap);
			o.readonly = true;
		}

		o = s.taboption('settings', Settingstitle);
		o.readonly = true;

		o = s.taboption('settings', ProfileSelector);
		o.readonly = true;

		o = s.taboption('settings', widgets.NetworkSelect, 'network', _('Network'), _('The network interface for inter-AP communication'));

		o = s.taboption('settings', form.Flag, 'syslog', _('Log messages to syslog'),_('default true'));
		o.default = '1';
		o.rmempty = false;

		o = s.taboption('settings', form.Flag, 'local_mode', _('Local mode'), _('Disable network communication')+' ('+_('default false')+')');
		o.rmempty = false;

		o = s.taboption('settings', form.Flag, 'ipv6', _('IPv6 mode'), _('Use IPv6 for remote exchange')+' ('+_('default false')+')');
		o.rmempty = false;


		o = s.taboption('settings', form.ListValue, 'debug_level', _('Debug level'));
		o.value('0', _('Fatal'));
		o.value('1', _('Info'));
		o.value('2', _('Verbose'));
		o.value('3', _('Some debug'));
		o.value('4', _('Network packet info'));
		o.value('5', _('All debug messages'));
		o.rmempty = false;
		o.editable = true;

		o = s.taboption('settings', form.Value, 'max_neighbor_reports', _('Max neighbor reports'), _('Maximum number of neighbor reports set for a node'));
		o.optional = true;
		o.placeholder = 8;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Value, 'sta_block_timeout', _('Sta block timeout'), _('Maximum amount of time (ms) a station may be blocked due to policy decisions'));
		o.optional = true;
		o.placeholder = 30000;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Value, 'local_sta_timeout', _('Local sta timeout'), _('Maximum amount of time (ms) a local unconnected station is tracked'));
		o.optional = true;
		o.placeholder = 120000;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Value, 'measurement_report_timeout', _('Measurement report timeout'), _('Maximum amount of time (ms) a measurement report is stored'));
		o.optional = true;
		o.placeholder = 120000;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Value, 'local_sta_update', _('Local sta update'), _('Local station information update interval (ms)'));
		o.optional = true;
		o.placeholder = 1000;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Value, 'max_retry_band', _('Max retry band'), _('Maximum number of consecutive times a station may be blocked by policy'));
		o.optional = true;
		o.placeholder = 5;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Value, 'seen_policy_timeout', _('Seen policy timeout'), _('Maximum idle time of a station entry (ms) to be considered for policy decisions'));
		o.optional = true;
		o.placeholder = 30000;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Value, 'load_balancing_threshold', _('Load balancing threshold'), _('Minimum number of stations delta between APs before load balancing policy is active'));
		o.optional = true;
		o.placeholder = 0;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Value, 'band_steering_threshold', _('Band steering threshold'), _('Minimum number of stations delta between bands before band steering policy is active'));
		o.optional = true;
		o.placeholder = 5;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Value, 'remote_update_interval', _('Remote update interval'), _('Interval (ms) between sending state updates to other APs'));
		o.optional = true;
		o.placeholder = 1000;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Value, 'remote_node_timeout', _('Remote node timeout'), _('Number of remote update intervals after which a remote-node is deleted'));
		o.optional = true;
		o.placeholder = 10;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Flag, 'assoc_steering', _('Assoc steering'), _('Allow rejecting assoc requests for steering purposes')+' ('+_('default false')+')');
		o.optional = true;

		o = s.taboption('settings', form.Flag, 'probe_steering', _('Probe steering'), _('Allow ignoring probe requests for steering purposes')+' ('+_('default false')+')');
		o.optional = true;

		o = s.taboption('settings', form.Value, 'min_connect_snr', _('Min connect SNR'), _('Minimum signal-to-noise ratio or signal level (dBm) to allow connections'));
		o.optional = true;
		o.placeholder = 0;
		o.datatype = 'integer';

		o = s.taboption('settings', form.Value, 'min_snr', _('Min SNR'), _('Minimum signal-to-noise ratio or signal level (dBm) to remain connected'));
		o.optional = true;
		o.placeholder = 0;
		o.datatype = 'integer';

		o = s.taboption('settings', form.Value, 'min_snr_kick_delay', _('Min SNR kick delay'), _('Timeout after which a station with SNR < min_SNR will be kicked'));
		o.optional = true;
		o.placeholder = 5000;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Value, 'steer_reject_timeout', _('Steer reject timeout'), _('Timeout (ms) for which a client will not be steered after rejecting a BSS-transition-request'));
		o.optional = true;
		o.placeholder = 60000;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Value, 'roam_process_timeout', _('Roam process timeout'), _('Timeout (in ms) after which a association following a disassociation is not seen as a roam'));
		o.optional = true;
		o.placeholder = 5000;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Value, 'roam_scan_snr', _('Roam scan SNR'), _('Minimum signal-to-noise ratio or signal level (dBm) before attempting to trigger client scans for roam'));
		o.optional = true;
		o.placeholder = 0;
		o.datatype = 'integer';

		o = s.taboption('settings', form.Value, 'roam_scan_tries', _('Roam scan tries'), _('Maximum number of client roaming scan trigger attempts'));
		o.optional = true;
		o.placeholder = 3;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Value, 'roam_scan_timeout', _('Roam scan timeout'),
			_('Retry scanning when roam_scan_tries is exceeded after this timeout (in ms).') +
			_(' In case this option is disabled, the client is kicked instead')
		);
		o.optional = true;
		o.placeholder = 0;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Value, 'roam_scan_interval', _('Roam scan interval'), _('Minimum time (ms) between client roaming scan trigger attempts'));
		o.optional = true;
		o.placeholder = 10000;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Value, 'roam_trigger_snr', _('Roam trigger SNR'), _('Minimum signal-to-noise ratio or signal level (dBm) before attempting to trigger forced client roaming'));
		o.optional = true;
		o.placeholder = 0;
		o.datatype = 'integer';

		o = s.taboption('settings', form.Value, 'roam_trigger_interval', _('Roam trigger interval'), _('Minimum time (ms) between client roaming trigger attempts'));
		o.optional = true;
		o.placeholder = 60000;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Value, 'roam_kick_delay', _('Roam kick delay'), _('Timeout (ms) for client roam requests. usteer will kick the client after this times out.'));
		o.optional = true;
		o.placeholder = 10000;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Value, 'signal_diff_threshold', _('Signal diff threshold'), _('Minimum signal strength difference until AP steering policy is active'));
		o.optional = true;
		o.placeholder = 0;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Value, 'initial_connect_delay', _('Initial connect delay'), _('Initial delay (ms) before responding to probe requests (to allow other APs to see packets as well)'));
		o.optional = true;
		o.placeholder = 0;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Flag, 'load_kick_enabled', _('Load kick enabled'), _('Enable kicking client on excessive channel load')+' ('+_('default false')+')');
		o.optional = true;

		o = s.taboption('settings', form.Value, 'load_kick_threshold', _('Load kick threshold'), _('Minimum channel load (%) before kicking clients'));
		o.optional = true;
		o.placeholder = 75;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Value, 'load_kick_delay', _('Load kick delay'), _('Minimum amount of time (ms) that channel load is above threshold before starting to kick clients'));
		o.optional = true;
		o.placeholder = 10000;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Value, 'load_kick_min_clients', _('Load kick min clients'), _('Minimum number of connected clients before kicking based on channel load'));
		o.optional = true;
		o.placeholder = 10;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Value, 'load_kick_reason_code', _('Load kick reason code'),
			_('Reason code on client kick based on channel load.') + ' Default: WLAN_REASON_DISASSOC_AP_BUSY)'
		);
		o.optional = true;
		o.placeholder = 5;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Value, 'band_steering_interval', _('Band steering interval'), _('Attempting to steer clients to a higher frequency-band every n ms. A value of 0 disables band-steering.'));
		o.optional = true;
		o.placeholder = (Initscript.includes('aggressiveness')) ? 30000: 120000;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Value, 'band_steering_min_snr', _('Band steering min SNR'), _('Minimal SNR or absolute signal a device has to maintain over band_steering_interval to be steered to a higher frequency band.'));
		o.optional = true;
		o.placeholder = -60;
		o.datatype = 'integer';

		o = s.taboption('settings', form.Value, 'link_measurement_interval', _('Link measurement interval'),
			_('Interval (ms) the device is sent a link-measurement request to help assess the bi-directional link quality.') +
			_('Setting the interval to 0 disables link-measurements.')
		);
		o.optional = true;
		o.placeholder = 30000;
		o.datatype = 'uinteger';

		o = s.taboption('settings', form.Value, 'node_up_script', _('Node up script'), _('Script to run after bringing up a node'));
		o.optional = true;
		o.datatype = 'string';

		o = s.taboption('settings', form.MultiValue, 'event_log_types', _('Event log types'), _('Message types to include in log.'));
		o.value('probe_req_accept');
		o.value('probe_req_deny');
		o.value('auth_req_accept');
		o.value('auth_req_deny');
		o.value('assoc_req_accept');
		o.value('assoc_req_deny');
		o.value('load_kick_trigger');
		o.value('load_kick_reset');
		o.value('load_kick_min_clients');
		o.value('load_kick_no_client');
		o.value('load_kick_client');
		o.value('signal_kick');
		o.optional = true;
		o.datatype = 'list(string)';

		o = s.taboption('settings', form.DynamicList, 'ssid_list', _('SSID list'), _('List of SSIDs to enable steering on')+' ('+_('empty means all')+')');
		WifiNetworks.forEach(function (wifiNetwork) {
			if (wifiNetwork && typeof wifiNetwork === 'object') 
				if (wifiNetwork.getSSID() && (!o.keylist || o.keylist.indexOf(wifiNetwork.getSSID()) === -1)) {
					o.value(wifiNetwork.getSSID())
				}
		});	
		o.optional = true;
		o.datatype = 'list(string)';

		if (Initscript.includes('aggressiveness')) {
			o = s.taboption('settings', form.ListValue, 'aggressiveness', _('Aggressiveness'), 
				_('Aggressiveness of BSS-transition-request to push a station to another node (AP or band).')
			);
			o.value('0', _('0 No active transition'));
			o.value('1', _('1 Passive BSS-transition-request'));
			o.value('2', _('2 BSS-transition-request with disassociation imminent'));
			o.value('3', _('3 BSS-transition-request with disassociation imminent and timer'));
			o.value('4', _('4 BSS-transition-request with disassociation imminent, timer and forced disassociation'));
			o.optional = true;
			o.datatype = 'uinteger';
		}
		
		if (Initscript.includes('aggressiveness_mac_list')) {
			o = s.taboption('settings', form.DynamicList, 'aggressiveness_mac_list', _('Aggressiveness mac list'), 
				_('List of MACs (lower case) to set aggressiveness per station, e.g. ff:ff:ff:ff:ff:ff,2')+' '+
				_('See option above for a list of numberical values')
			);
			o.optional = true;
			o.datatype = 'list(string)';
		}

		if (Initscript.includes('reassociation_delay')) {
			o = s.taboption('settings', form.Value, 'reassociation_delay', _('Reassociation delay'), 
				_('Timeout (s in "1024ms") a station is requested to avoid reassociation after bss transition')
			);
			o.optional = true;
			o.placeholder = 30;
			o.datatype = 'uinteger';
		}

		if (Initscript.includes('band_steering_signal_threshold')) {
			o = s.taboption('settings', form.Value, 'band_steering_signal_threshold', _('Band steering signal threshold'), 
				_('SNR difference that the signal must be better compared to signal was on connection to node.')+' '+
				_('Avoids conflicts between roaming and band-steering policies.')+' '+
				_('A value of 0 disables threshold.')
			);
			o.optional = true;
			o.placeholder = 0;
			o.datatype = 'uinteger';		
		}

		footerdata = this.super('addFooter', []);
		o = s.taboption('settings', Settingsfooter);
		o.readonly = true;

		return m.render().then(L.bind(function(m, nodes) {
			poll.add(L.bind(function() {
				return Promise.all([
				rpc.list('usteer'),
				this.callHostHints().catch (function (){return null;}),
				this.callGetRemotehosts().catch (function (){return null;}),
				this.callGetRemoteinfo().catch (function (){return null;}),
				this.callGetLocalinfo().catch (function (){return null;}),
				this.callGetClients().catch (function (){return null;})
				]).then(L.bind(this.poll_status, this, nodes));
			}, this), 5);
			return nodes;
		}, this, m));
	},
	handleReset(ev) {
		footerdata = this.super('addFooter', []);
		return this.super('handleReset',ev);
	},	
	handleSave(ev) {
		footerdata = this.super('addFooter', []);
		return this.super('handleSave',ev);
	},
	addFooter() { 
		return null;
	},
});
