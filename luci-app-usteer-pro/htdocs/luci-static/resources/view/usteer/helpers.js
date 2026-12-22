'use strict';
'require baseclass';

/*
 * Pure data and UCI mapping helpers for luci-app-usteer-pro.
 *
 * Everything that knows daemon option types, profile shapes or documented UCI
 * section fields lives in this module so daemon-parity adjustments stay in one
 * place. No browser or rpc/uci calls are made here.
 */

var CONFIG = 'usteer-pro';

var SECTION_TYPES = [ 'ap_class', 'ap_class_radio', 'mac_override' ];

/*
 * Documented UCI section layout. `option` is the schema option name that
 * carries the array of these sections, `uciType` is the UCI section type.
 * Add new daemon section fields here (or they are preserved verbatim when
 * read from the daemon config).
 */
var SECTION_SPECS = {
	ap_class: {
		option: 'ap_classes',
		uciType: 'ap_class',
		identity: 'name',
		fields: [
			{ name: 'name', kind: 'string' },
			{ name: 'role', kind: 'string', default: 'normal' },
			{ name: 'tier', kind: 'int' },
			{ name: 'capacity_weight', kind: 'int' },
			{ name: 'signal_offset', kind: 'int' },
			{ name: 'protected', kind: 'bool', default: false },
			{ name: 'fallback_only', kind: 'bool', default: false }
		]
	},
	ap_class_radio: {
		option: 'ap_class_radios',
		uciType: 'ap_class_radio',
		identity: 'radio',
		fields: [
			{ name: 'radio', kind: 'string' },
			{ name: 'ap_class', kind: 'string' }
		]
	},
	mac_override: {
		option: 'mac_overrides',
		uciType: 'mac_override',
		identity: 'mac',
		fields: [
			{ name: 'mac', kind: 'string' },
			{ name: 'mode', kind: 'string', default: 'auto' },
			{ name: 'preferred_method', kind: 'string', default: 'any' },
			{ name: 'forbidden_method', kind: 'string', default: 'none' },
			{ name: 'aggressiveness', kind: 'int' }
		]
	}
};

var ROLES = [ 'normal', 'directional', 'edge', 'last_resort' ];
var OVERRIDE_MODES = [ 'auto', 'never', 'sticky' ];
var PREFERRED_METHODS = [ 'any', 'bss_tm', 'probe_auth_assoc' ];
var FORBIDDEN_METHODS = [ 'none', 'bss_tm', 'probe_auth_assoc', 'kick' ];
var PROFILE_ORDER = [ 'balanced', 'temporary', 'high_density', 'legacy_iot', 'monitor_only' ];
var PROFILE_TITLES = {
	balanced: _('Balanced (default)'),
	temporary: _('Temporary / mixed venue'),
	high_density: _('High density'),
	legacy_iot: _('Legacy / IoT friendly'),
	monitor_only: _('Monitor only')
};

function clone(value) {
	if (Array.isArray(value))
		return value.map(clone);
	if (value && typeof value === 'object') {
		var out = {};
		Object.keys(value).forEach(function(k) { out[k] = clone(value[k]); });
		return out;
	}
	return value;
}

function stableStringify(value) {
	if (Array.isArray(value))
		return '[' + value.map(stableStringify).join(',') + ']';
	if (value && typeof value === 'object') {
		return '{' + Object.keys(value).sort().map(function(k) {
			return JSON.stringify(k) + ':' + stableStringify(value[k]);
		}).join(',') + '}';
	}
	return JSON.stringify(value);
}

function valuesEqual(a, b) {
	return stableStringify(a) === stableStringify(b);
}

function has(obj, key) {
	return obj != null && Object.prototype.hasOwnProperty.call(obj, key);
}

function typeKind(type) {
	var t = String(type == null ? '' : type).trim().toLowerCase();
	if (t === 'bool' || t === 'boolean')
		return 'bool';
	if (t === 'int' || t === 'integer' || t === 'i32' || t === 'number')
		return 'int';
	if (t === 'uint' || t === 'u32' || t === 'u16' || t === 'u8' || t === 'unsigned')
		return 'uint';
	if (t === 'string' || t === 'str' || t === 'text')
		return 'string';
	if (t === 'list' || t === 'array' || t === 'string_array' || t === 'stringarray' || t === 'string_list')
		return 'list';
	if (t === 'section' || t === 'sections' || t === 'array_section' || t === 'table' ||
	    t === 'ap_classes' || t === 'ap_class_radios' || t === 'mac_overrides' ||
	    t === 'ap_class' || t === 'ap_class_radio' || t === 'mac_override')
		return 'section';
	return null;
}

function isKnownTypeKind(kind) {
	return kind === 'bool' || kind === 'int' || kind === 'uint' || kind === 'string' || kind === 'list' || kind === 'section';
}

function sectionSpecForOption(opt) {
	var name = opt && opt.name;
	for (var key in SECTION_SPECS) {
		var spec = SECTION_SPECS[key];
		if (spec.option === name)
			return spec;
	}
	var bt = String(opt && opt.base_type || opt && opt.item_type || '').toLowerCase();
	if (bt === 'ap_class' || bt === 'ap_classes')
		return SECTION_SPECS.ap_class;
	if (bt === 'ap_class_radio' || bt === 'ap_class_radios')
		return SECTION_SPECS.ap_class_radio;
	if (bt === 'mac_override' || bt === 'mac_overrides')
		return SECTION_SPECS.mac_override;
	return null;
}

function normalizeOption(raw) {
	var rawType = raw && raw.type != null ? String(raw.type) : '';
	var kind = typeKind(rawType);
	var opt = {
		name: String(raw && raw.name || ''),
		type: rawType || 'string',
		kind: kind || 'string',
		unknownType: !kind || !isKnownTypeKind(kind),
		default: clone(raw ? raw.default : undefined),
		group: String(raw && raw.group || 'general'),
		advanced: !!(raw && raw.advanced),
		unit: raw && raw.unit != null ? String(raw.unit) : '',
		min: raw && raw.min != null && raw.min !== '' ? Number(raw.min) : null,
		max: raw && raw.max != null && raw.max !== '' ? Number(raw.max) : null,
		description: String(raw && raw.description || ''),
		raw: raw || {}
	};
	var maxlen = raw && (raw.maxlen != null ? raw.maxlen : raw.max_length != null ? raw.max_length : raw.maxLength);
	if (maxlen != null && maxlen !== '')
		opt.maxlen = Number(maxlen);
	if (opt.kind === 'uint' && opt.min == null)
		opt.min = 0;
	var spec = sectionSpecForOption(opt);
	if (spec) {
		/* Section arrays are documented by name even when the daemon emits type "array". */
		opt.kind = 'section';
		opt.sectionSpec = spec;
	} else if (opt.kind === 'section') {
		opt.sectionSpec = {
			option: opt.name,
			uciType: null,
			identity: null,
			fields: []
		};
	}
	if (Array.isArray(raw && raw.values))
		opt.values = raw.values.slice();
	if (Array.isArray(raw && raw.enum))
		opt.values = raw.enum.slice();
	return opt;
}

function normalizeSchema(schema) {
	var warnings = [];
	var rawOptions = schema && Array.isArray(schema.options) ? schema.options : [];
	var options = [];
	rawOptions.forEach(function(o, idx) {
		if (!o || typeof o !== 'object' || typeof o.name !== 'string' || o.name.length === 0) {
			warnings.push(_('Schema option at index %s is missing a usable name and cannot be edited.').format(String(idx)));
			return;
		}
		var opt = normalizeOption(o);
		if (opt.unknownType)
			warnings.push(_('Option %s uses unknown type "%s"; it is shown read-only as text.').format(opt.name, opt.type));
		if (opt.kind === 'section' && (!opt.sectionSpec || !opt.sectionSpec.fields || !opt.sectionSpec.fields.length))
			warnings.push(_('Section option %s has no documented UCI mapping in this app; its value is shown read-only.').format(opt.name));
		options.push(opt);
	});
	var rawProfiles = schema && Array.isArray(schema.profiles) ? schema.profiles : [];
	var profiles = rawProfiles.filter(function(p) {
		return p && typeof p === 'object' && typeof p.name === 'string' && p.name.length > 0;
	}).map(function(p) {
		return {
			name: p.name,
			title: String(p.title || p.name),
			description: String(p.description || ''),
			options: p.options && typeof p.options === 'object' && !Array.isArray(p.options) ? clone(p.options) : {}
		};
	});
	var order = function(name) {
		var i = PROFILE_ORDER.indexOf(name);
		return i < 0 ? 99 : i;
	};
	profiles.sort(function(a, b) {
		return order(a.name) - order(b.name) || a.name.localeCompare(b.name);
	});
	return {
		schema_version: schema && schema.schema_version != null ? schema.schema_version : null,
		options: options,
		profiles: profiles,
		warnings: warnings
	};
}

function optionMap(schema) {
	var map = {};
	(schema.options || []).forEach(function(opt) { map[opt.name] = opt; });
	return map;
}

function defaultConfig(schema) {
	var out = {};
	(schema.options || []).forEach(function(opt) {
		out[opt.name] = clone(opt.default);
	});
	return out;
}

function normalizeScalar(opt, value) {
	if (value === undefined || value === null)
		return undefined;
	var kind = opt.kind;
	if (kind === 'bool') {
		if (typeof value === 'boolean')
			return value;
		if (typeof value === 'number')
			return value !== 0;
		var s = String(value).trim().toLowerCase();
		if ([ '1', 'true', 'on', 'yes', 'enabled' ].indexOf(s) >= 0)
			return true;
		if ([ '0', 'false', 'off', 'no', 'disabled', '' ].indexOf(s) >= 0)
			return false;
		return Boolean(value);
	}
	if (kind === 'int' || kind === 'uint') {
		var n = typeof value === 'number' ? value : Number(String(value).trim());
		return Number.isFinite(n) ? n : value;
	}
	if (kind === 'list') {
		if (Array.isArray(value))
			return value.map(function(v) { return String(v); });
		if (typeof value === 'string')
			return value.trim() === '' ? [] : value.trim().split(/\s+/);
		return [ String(value) ];
	}
	if (kind === 'string')
		return String(value);
	return clone(value);
}

function normalizeSectionValue(spec, raw) {
	if (raw == null)
		return null;
	if (typeof raw !== 'object' || Array.isArray(raw))
		return raw;
	var out = {};
	var known = {};
	(spec.fields || []).forEach(function(field) {
		known[field.name] = true;
		var val = raw[field.name];
		if (val === undefined || val === null || val === '') {
			if (has(field, 'default'))
				out[field.name] = clone(field.default);
			return;
		}
		if (field.kind === 'bool') {
			out[field.name] = normalizeScalar({ kind: 'bool' }, val);
		}
		else if (field.kind === 'int') {
			var n = typeof val === 'number' ? val : Number(String(val).trim());
			if (Number.isFinite(n))
				out[field.name] = n;
			else
				out[field.name] = val;
		}
		else {
			out[field.name] = String(val);
		}
	});
	Object.keys(raw).forEach(function(k) {
		if (k.charAt(0) === '.' || known[k])
			return;
		if (raw[k] === undefined || raw[k] === null || raw[k] === '')
			return;
		out[k] = clone(raw[k]);
	});
	return out;
}

function normalizeOptionValue(opt, value) {
	if (opt.kind === 'section') {
		var spec = opt.sectionSpec;
		var arr = Array.isArray(value) ? value : [];
		return arr.map(function(item) { return normalizeSectionValue(spec, item); }).filter(Boolean);
	}
	var n = normalizeScalar(opt, value);
	if (n === undefined)
		n = clone(opt.default);
	if (opt.kind === 'bool')
		return !!n;
	if (opt.kind === 'int' || opt.kind === 'uint')
		return Number.isFinite(Number(n)) ? Number(n) : n;
	if (opt.kind === 'list')
		return Array.isArray(n) ? n : [];
	if (opt.kind === 'string')
		return n == null ? '' : String(n);
	return n;
}

function normalizeConfig(schema, config) {
	var out = {};
	var map = optionMap(schema);
	(schema.options || []).forEach(function(opt) {
		var val = config && has(config, opt.name) ? config[opt.name] : opt.default;
		out[opt.name] = normalizeOptionValue(opt, val);
	});
	if (config && typeof config === 'object') {
		Object.keys(config).forEach(function(k) {
			if (!has(map, k))
				out[k] = clone(config[k]);
		});
	}
	return out;
}

function effectiveConfig(schema, config, uciGlobal, patch) {
	var out = defaultConfig(schema);
	var map = optionMap(schema);
	if (config && typeof config === 'object') {
		Object.keys(config).forEach(function(k) {
			if (!has(map, k))
				out[k] = clone(config[k]);
		});
	}
	(schema.options || []).forEach(function(opt) {
		if (patch && has(patch, opt.name)) {
			out[opt.name] = normalizeOptionValue(opt, patch[opt.name]);
			return;
		}
		if (uciGlobal && has(uciGlobal, opt.name) &&
		    (opt.kind !== 'section' || Array.isArray(uciGlobal[opt.name]))) {
			var uval = opt.kind === 'section'
				? uciGlobal[opt.name]
				: normalizeScalar(opt, uciGlobal[opt.name]);
			out[opt.name] = normalizeOptionValue(opt, uval);
			return;
		}
		if (config && has(config, opt.name)) {
			out[opt.name] = normalizeOptionValue(opt, config[opt.name]);
			return;
		}
		out[opt.name] = normalizeOptionValue(opt, opt.default);
	});
	return out;
}

function defaultEquals(schema, opt, value) {
	return valuesEqual(normalizeOptionValue(opt, value), normalizeOptionValue(opt, opt.default));
}

function formatScalar(opt, value) {
	var kind = opt.kind;
	if (kind === 'bool')
		return value ? _('Enabled') : _('Disabled');
	if (kind === 'list') {
		var arr = Array.isArray(value) ? value : [];
		return arr.length ? arr.join(', ') : _('None');
	}
	if (kind === 'string')
		return value === '' || value == null ? _('(empty)') : String(value);
	if (kind === 'int' || kind === 'uint') {
		var s = value == null || value === '' ? _('(not set)') : String(value);
		if (s !== _('(not set)') && opt.unit)
			s += ' ' + opt.unit;
		return s;
	}
	return String(value == null ? '' : value);
}

function sectionIdentity(spec, item) {
	var id = spec && spec.identity;
	var val = id && item ? item[id] : '';
	return val == null ? '' : String(val).toLowerCase();
}

function normalizeForOption(opt, value) {
	if (opt.kind === 'section') {
		var spec = opt.sectionSpec;
		return normalizeOptionValue(opt, value).slice().sort(function(a, b) {
			return sectionIdentity(spec, a).localeCompare(sectionIdentity(spec, b)) ||
			       stableStringify(a).localeCompare(stableStringify(b));
		});
	}
	return normalizeOptionValue(opt, value);
}

function validateOption(opt, value) {
	if (opt.kind === 'bool') {
		if (typeof value !== 'boolean')
			return _('Must be enabled or disabled.');
		return null;
	}
	if (opt.kind === 'int' || opt.kind === 'uint') {
		if (value === '' || value === null || typeof value === 'boolean')
			return _('Enter a whole number.');
		var n = Number(value);
		if (!Number.isFinite(n) || Math.floor(n) !== n)
			return _('Enter a whole number.');
		if (opt.kind === 'uint' && n < 0)
			return _('Must be zero or greater.');
		var min = opt.min != null ? opt.min : (opt.kind === 'uint' ? 0 : null);
		var max = opt.max;
		if (min != null && n < min)
			return _('Must be at least %s%s.').format(String(min), opt.unit ? ' ' + opt.unit : '');
		if (max != null && n > max)
			return _('Must be at most %s%s.').format(String(max), opt.unit ? ' ' + opt.unit : '');
		return null;
	}
	if (opt.kind === 'string') {
		if (typeof value !== 'string')
			return _('Must be text.');
		if (opt.maxlen != null && Number.isFinite(opt.maxlen) && value.length > opt.maxlen)
			return _('Must be at most %s characters.').format(String(opt.maxlen));
		return null;
	}
	if (opt.kind === 'list') {
		if (!Array.isArray(value))
			return _('Must be a list.');
		for (var i = 0; i < value.length; i++) {
			if (typeof value[i] !== 'string' || value[i].trim() === '')
				return _('List entries must be non-empty text.');
			if (/[\r\n]/.test(value[i]))
				return _('List entries cannot contain line breaks.');
		}
		return null;
	}
	if (opt.kind === 'section') {
		if (!Array.isArray(value))
			return _('Must be a list of sections.');
		var spec = opt.sectionSpec;
		for (var j = 0; j < value.length; j++) {
			var item = value[j];
			if (!item || typeof item !== 'object' || Array.isArray(item))
				return _('Invalid section entry.');
			if (spec.identity && !String(item[spec.identity] || '').trim())
				return _('Each entry needs a %s.').format(spec.identity);
			if (spec === SECTION_SPECS.ap_class && item.role && ROLES.indexOf(item.role) < 0)
				return _('Role must be one of: %s.').format(ROLES.join(', '));
			if (spec === SECTION_SPECS.mac_override) {
				if (item.mode && OVERRIDE_MODES.indexOf(item.mode) < 0)
					return _('Mode must be auto, never or sticky.');
				if (item.preferred_method && PREFERRED_METHODS.indexOf(item.preferred_method) < 0)
					return _('Preferred method is invalid.');
				if (item.forbidden_method && FORBIDDEN_METHODS.indexOf(item.forbidden_method) < 0)
					return _('Forbidden method is invalid.');
				if (item.aggressiveness != null && item.aggressiveness !== '' &&
				    (!Number.isInteger(Number(item.aggressiveness)) || Number(item.aggressiveness) < 0 || Number(item.aggressiveness) > 4))
					return _('Aggressiveness must be 0 to 4.');
			}
		}
		return null;
	}
	return null;
}

function rangeText(opt) {
	var parts = [];
	if (opt.min != null || opt.max != null) {
		if (opt.min != null && opt.max != null)
			parts.push(String(opt.min) + '–' + String(opt.max));
		else if (opt.min != null)
			parts.push(_('minimum %s').format(String(opt.min)));
		else
			parts.push(_('maximum %s').format(String(opt.max)));
	}
	if (opt.unit)
		parts.push(opt.unit);
	return parts.join(' ');
}

function listOptionItems(opt, value) {
	if (Array.isArray(value))
		return value.slice();
	return String(value || '').trim() === '' ? [] : String(value).trim().split(/\s+/);
}

function getProfile(schema, name) {
	if (!name || !schema || !Array.isArray(schema.profiles))
		return null;
	for (var i = 0; i < schema.profiles.length; i++)
		if (schema.profiles[i].name === name)
			return schema.profiles[i];
	return null;
}

function profileTitle(schema, name) {
	var p = getProfile(schema, name);
	return p ? p.title : (PROFILE_TITLES[name] || name || _('Custom settings'));
}

function profileDiff(schema, profile, current) {
	var map = optionMap(schema);
	var changed = [];
	var skipped = [];
	if (!profile)
		return { changed: changed, skipped: skipped };
	Object.keys(profile.options || {}).forEach(function(name) {
		var opt = map[name];
		if (!opt) {
			skipped.push({
				name: name,
				value: profile.options[name],
				reason: _('Option is not present in the daemon schema.')
			});
			return;
		}
		if (opt.unknownType) {
			skipped.push({
				name: name,
				value: profile.options[name],
				reason: _('Option type "%s" is not supported by this app.').format(opt.type)
			});
			return;
		}
		if (opt.kind === 'section') {
			skipped.push({
				name: name,
				value: profile.options[name],
				reason: _('Section options are not changed by profiles.')
			});
			return;
		}
		var next = normalizeOptionValue(opt, profile.options[name]);
		var err = validateOption(opt, next);
		if (err) {
			skipped.push({
				name: name,
				value: profile.options[name],
				reason: _('Profile value is invalid: %s').format(err)
			});
			return;
		}
		var cur = normalizeOptionValue(opt, current ? current[name] : opt.default);
		if (!valuesEqual(cur, next)) {
			changed.push({
				name: name,
				opt: opt,
				current: cur,
				next: next
			});
		}
	});
	return { changed: changed, skipped: skipped };
}

function currentProfileName(schema, status, config) {
	if (status && status.profile) {
		if (status.profile === 'custom')
			return 'custom';
		if (getProfile(schema, status.profile))
			return status.profile;
	}
	if (!schema || !schema.profiles || !schema.profiles.length)
		return status && status.profile ? status.profile : null;
	for (var i = 0; i < schema.profiles.length; i++) {
		var profile = schema.profiles[i];
		var keys = Object.keys(profile.options || {});
		if (!keys.length)
			continue;
		var match = keys.every(function(name) {
			var map = optionMap(schema);
			var opt = map[name];
			if (!opt || opt.kind === 'section')
				return true;
			return valuesEqual(normalizeOptionValue(opt, config ? config[name] : undefined),
			                   normalizeOptionValue(opt, profile.options[name]));
		});
		if (match)
			return profile.name;
	}
	return 'custom';
}

function normalizeMac(mac) {
	if (mac == null)
		return null;
	var s = String(mac).trim().toLowerCase();
	if (/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(s))
		return s;
	var hex = s.replace(/[^0-9a-f]/g, '');
	if (hex.length === 12)
		return hex.match(/../g).join(':');
	return null;
}

function normalizeMacList(value) {
	if (!value)
		return [];
	return String(value).toLowerCase().replace(/[^0-9a-f]/g, ' ').trim().split(/\s+/).filter(Boolean).map(function(h) {
		return h.length === 12 ? h.match(/../g).join(':') : h;
	});
}

function sectionToUciValue(field, value) {
	if (value === undefined || value === null || value === '')
		return null;
	if (field.kind === 'bool')
		return value ? '1' : '0';
	if (field.kind === 'int')
		return Number.isFinite(Number(value)) ? String(Number(value)) : null;
	if (field.kind === 'string')
		return String(value);
	return value == null ? null : String(value);
}

function uciValueForOption(opt, value) {
	if (opt.kind === 'section')
		return undefined;
	if (value === undefined || value === null)
		return null;
	if (opt.kind === 'bool')
		return value ? '1' : '0';
	if (opt.kind === 'int' || opt.kind === 'uint') {
		var n = Number(value);
		return Number.isFinite(n) ? String(n) : null;
	}
	if (opt.kind === 'list') {
		var arr = Array.isArray(value) ? value.filter(function(v) { return String(v) !== ''; }) : [];
		return arr.length ? arr.map(String) : null;
	}
	if (opt.kind === 'string') {
		var s = String(value);
		return s === '' ? null : s;
	}
	return value == null ? null : String(value);
}

function parseUciGlobalOption(opt, raw) {
	if (raw === undefined)
		return undefined;
	if (opt.kind === 'bool')
		return normalizeScalar({ kind: 'bool' }, raw);
	if (opt.kind === 'int' || opt.kind === 'uint')
		return normalizeScalar({ kind: 'int' }, raw);
	if (opt.kind === 'list') {
		if (Array.isArray(raw))
			return raw.map(String);
		var s = String(raw).trim();
		return s === '' ? [] : s.split(/\s+/);
	}
	return Array.isArray(raw) ? raw.map(String).join(' ') : String(raw);
}

function stripSectionMeta(sec) {
	var out = {};
	Object.keys(sec || {}).forEach(function(k) {
		if (k.charAt(0) !== '.')
			out[k] = clone(sec[k]);
	});
	return out;
}

function uciSectionArray(sections, spec) {
	var out = [];
	(sections || []).forEach(function(sec) {
		if (!sec || sec['.type'] !== spec.uciType)
			return;
		var raw = stripSectionMeta(sec);
		var norm = normalizeSectionValue(spec, raw);
		if (norm)
			out.push(norm);
	});
	return out;
}

function findGlobalSection(sections, globalTypes) {
	var list = Array.isArray(sections) ? sections : [];
	var preferred = globalTypes || [ 'settings' ];
	var i;
	for (i = 0; i < list.length; i++)
		if (list[i] && preferred.indexOf(list[i]['.type']) >= 0)
			return list[i];
	for (i = 0; i < list.length; i++)
		if (list[i] && SECTION_TYPES.indexOf(list[i]['.type']) < 0)
			return list[i];
	return null;
}

function findSectionBy(sections, uciType, field, value) {
	var target = String(value == null ? '' : value).toLowerCase();
	for (var i = 0; i < (sections || []).length; i++) {
		var sec = sections[i];
		if (!sec || sec['.type'] !== uciType)
			continue;
		if (String(sec[field] == null ? '' : sec[field]).toLowerCase() === target)
			return sec;
	}
	return null;
}

function uciSectionsOfType(sections, uciType) {
	return (sections || []).filter(function(sec) {
		return sec && sec['.type'] === uciType;
	});
}

function sectionSpecByOption(schema, optionName) {
	var opt = optionMap(schema || { options: [] })[optionName];
	if (opt && opt.kind === 'section' && opt.sectionSpec)
		return opt.sectionSpec;
	for (var key in SECTION_SPECS)
		if (SECTION_SPECS[key].option === optionName)
			return SECTION_SPECS[key];
	return null;
}

function reasonText(code) {
	var s = String(code || '').toLowerCase();
	var map = {
		method_missing: _('The daemon does not provide this method (method mismatch or older daemon).'),
		object_missing: _('The usteer-pro daemon is not reachable over ubus.')
	};
	return map[s] || '';
}

return baseclass.extend({
	CONFIG: CONFIG,
	SECTION_TYPES: SECTION_TYPES,
	SECTION_SPECS: SECTION_SPECS,
	ROLES: ROLES,
	OVERRIDE_MODES: OVERRIDE_MODES,
	PREFERRED_METHODS: PREFERRED_METHODS,
	FORBIDDEN_METHODS: FORBIDDEN_METHODS,
	PROFILE_ORDER: PROFILE_ORDER,
	PROFILE_TITLES: PROFILE_TITLES,
	clone: clone,
	stableStringify: stableStringify,
	valuesEqual: valuesEqual,
	has: has,
	typeKind: typeKind,
	normalizeSchema: normalizeSchema,
	normalizeOption: normalizeOption,
	normalizeConfig: normalizeConfig,
	effectiveConfig: effectiveConfig,
	optionMap: optionMap,
	defaultConfig: defaultConfig,
	normalizeOptionValue: normalizeOptionValue,
	normalizeForOption: normalizeForOption,
	defaultEquals: defaultEquals,
	formatScalar: formatScalar,
	validateOption: validateOption,
	rangeText: rangeText,
	listOptionItems: listOptionItems,
	getProfile: getProfile,
	profileTitle: profileTitle,
	profileDiff: profileDiff,
	currentProfileName: currentProfileName,
	normalizeMac: normalizeMac,
	normalizeMacList: normalizeMacList,
	sectionToUciValue: sectionToUciValue,
	uciValueForOption: uciValueForOption,
	parseUciGlobalOption: parseUciGlobalOption,
	uciSectionArray: uciSectionArray,
	findGlobalSection: findGlobalSection,
	findSectionBy: findSectionBy,
	uciSectionsOfType: uciSectionsOfType,
	sectionSpecByOption: sectionSpecByOption,
	reasonText: reasonText
});
