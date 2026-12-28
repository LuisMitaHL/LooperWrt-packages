#
# Copyright (C) 2021 CZ.NIC, z. s. p. o. (https://www.nic.cz/)
#
# This is free software, licensed under the GNU General Public License v2.
# See /LICENSE for more information.
#

include $(TOPDIR)/rules.mk

PKG_NAME:=tailscale
PKG_VERSION:=1.106.6
PKG_RELEASE:=1

PKG_SOURCE:=$(PKG_NAME)-$(PKG_VERSION).tar.gz
PKG_SOURCE_URL:=https://codeload.github.com/tailscale/tailscale/tar.gz/v$(PKG_VERSION)?
PKG_HASH:=cf9175a76c7167d0bd11d95b084cd896925ed04c48536df7031004345362e18d

PKG_MAINTAINER:=Zephyr Lykos <self@mochaa.ws>, \
		Sandro Jäckel <sandro.jaeckel@gmail.com>
PKG_LICENSE:=BSD-3-Clause
PKG_LICENSE_FILES:=LICENSE
PKG_CPE_ID:=cpe:/a:tailscale:tailscale

PKG_BUILD_DIR:=$(BUILD_DIR)/tailscale-$(PKG_VERSION)
# v1.106.6 go.mod requires go >= 1.27.4, but the openwrt-25.12 feed default
# (GO_DEFAULT_VERSION) is still 1.26 and golang-package.mk pins
# GOTOOLCHAIN=local, so the generic golang/host would fail. Pin the versioned
# host Go explicitly (same pattern as telegraf); the packages-feed
# golang1.27 Makefile on openwrt-25.12 carries go 1.27.4 since the 2026-11-10
# bump (46d425591, feeds update picks it up).
PKG_BUILD_DEPENDS:=golang1.27/host
PKG_BUILD_PARALLEL:=1
PKG_BUILD_FLAGS:=no-mips16

GO_PKG:=tailscale.com/cmd/tailscaled
# -s -w: drop Go symbol table + DWARF (OpenWrt strips anyway; saves ~20%).
GO_PKG_LDFLAGS:=-s -w -X 'tailscale.com/version.longStamp=$(PKG_VERSION)-$(PKG_RELEASE) (OpenWrt)'
GO_PKG_LDFLAGS_X:=tailscale.com/version.shortStamp=$(PKG_VERSION)
# "extra-small" feature set for 16 MiB flash devices (mt7621 etc.).
# Generated with the upstream resolver (regenerate on every version bump —
# never hand-edit, tags drift between releases):
#   go run ./cmd/featuretags --min --add=cli,osrouter,advertiseroutes,advertiseexitnode,useroutes,useexitnode,dns,portmapper,cachenetmap,health,unixsocketidentity,ipnbus,dnsresolvecache
# (then strip ts_omit_debug again, see NOTE below — featuretags --min emits
# it — and keep netstack: see the QUAD-100 NOTE below).
# Kept on purpose: raw-socket disco (ts_omit_listenrawdisco removed) for more
# robust NAT traversal message receiving, headscale OIDC login (--login-server),
# subnet routers, exit nodes, --advertise-tags, MagicDNS/DNS config,
# NAT-PMP/UPnP for port forwards, unix socket LocalAPI identity, and persistent
# TLS-verified DNS answers for broken-DNS boots (dnsresolvecache; writes to
# <VarRoot>/dns-cache, i.e. /etc/tailscale/dns-cache on this image).
# NOTE: ipnbus deliberately kept (featuretags --min would omit it).
# tailscale#20709: the HasIPNBus gate in cmd/tailscale/cli/up.go sits
# BEFORE Start()/StartLoginInteractive(), so a ts_omit_ipnbus build's
# `tailscale up` prints "binary built with ts_omit_ipnbus; not waiting
# for completion" and never starts the backend or login (no auth URL,
# prefs unapplied) — headscale OIDC login would be impossible. The
# daemon also skips registering /localapi/v0/watch-ipn-bus, the stream
# that surfaces AuthURL. Upstream bug, open; cost of keeping it is ~0
# (gate is a const bool + one localapi route).
# Dropped: ts ssh, serve/funnel, iptables (fw4=nftables
# only), bakedroots (ca-bundle already a hard dep), logtail/netlog (TS_NO_LOGS_NO_SUPPORT),
# self-update, cloud/NAS integrations, taildrop, tap, tpm.
# NOTE: ts_omit_exitnodehealth added with the 1.106.4 bump (new tag in that
# release's registry); it only registers the exit-node health warnings
# (feature/condregister/maybe_exitnodehealth.go), which the fleet does not use.
# NOTE: ts_omit_debug is deliberately NOT set — ipn/localapi/debug.go
# (gated !ts_omit_debug) serves "current-netmap" and "force-netmap-update",
# which tailscale-route-watchdog's `tailscale debug netmap|force-netmap-update`
# heal path depends on.
# NOTE: netstack deliberately NOT omitted (featuretags --min emits it as a
# dep of serve, which stays omitted — the hooks it feeds are optional and
# `cmd/tailscaled/deps_test.go` has no cross-constraint). QUAD-100: on Linux
# tailscaled installs a 100.100.100.100/32 route on tailscale0
# (ipn/ipnlocal/local.go, roundRoutes), and the ONLY piece that terminates
# traffic to that service IP is wgengine/netstack's handleLocalPackets —
# it absorbs the packet and hands UDP/53 to dns.Manager.Query (and TCP
# 53/80 to the DNS/HTTP handlers); the resolver never binds a socket of
# its own. With ts_omit_netstack the packet falls through to wireguard-go,
# where no peer owns quad-100, and is dropped silently — `dig
# @100.100.100.100` on the router dies with a conntrack "no associated
# peer node" log line. This is exactly tailscale's own comment on the
# code path. Re-enabling netstack does NOT imply `--accept-dns`: with
# accept-dns=false the OS config stays trivial (no resolv.conf rewrite)
# while the internal resolver still answers tailnet names from the live
# per-node index (ipnlocal wires magicDNSHosts{b} unconditionally when
# buildfeatures.HasDNS, and tsdns consults it before any other source);
# MagicDNS just needs to be enabled tailnet-side. Cost: +2.56 MB raw arm64
# binary (-s -w), ~+1 MB compressed apk; the mt7621/core_lite images take
# the same build (more userspace buffers under netstack traffic).
GO_PKG_TAGS:=ts_include_cli,ts_omit_ace,ts_omit_acme,ts_omit_androidbin,ts_omit_androiddns,ts_omit_appconnectors,ts_omit_aws,ts_omit_bakedroots,ts_omit_bird,ts_omit_captiveportal,ts_omit_capture,ts_omit_cliconndiag,ts_omit_clientmetrics,ts_omit_clientupdate,ts_omit_cloud,ts_omit_colorable,ts_omit_completion,ts_omit_completion_scripts,ts_omit_conn25,ts_omit_connreject,ts_omit_dbus,ts_omit_debugeventbus,ts_omit_debugportmapper,ts_omit_desktop_sessions,ts_omit_doctor,ts_omit_drive,ts_omit_exitnodehealth,ts_omit_favorites,ts_omit_flashappliance,ts_omit_gro,ts_omit_hujsonconf,ts_omit_identityfederation,ts_omit_iptables,ts_omit_kube,ts_omit_linkspeed,ts_omit_linuxdnsfight,ts_omit_logtail,ts_omit_netlog,ts_omit_networkmanager,ts_omit_oauthkey,ts_omit_outboundproxy,ts_omit_portlist,ts_omit_posture,ts_omit_qrcodes,ts_omit_relayserver,ts_omit_remoteconfig,ts_omit_resolved,ts_omit_routecheck,ts_omit_runtimemetrics,ts_omit_sdnotify,ts_omit_serve,ts_omit_serviceclientprefs,ts_omit_ssh,ts_omit_synology,ts_omit_syslog,ts_omit_syspolicy,ts_omit_systray,ts_omit_taildrop,ts_omit_tailnetlock,ts_omit_tap,ts_omit_tpm,ts_omit_tundevstats,ts_omit_useproxy,ts_omit_usermetrics,ts_omit_wakeonlan,ts_omit_webbrowser,ts_omit_webclient

include $(INCLUDE_DIR)/package.mk
include $(TOPDIR)/feeds/packages/lang/golang/golang-package.mk

define Package/tailscale
  SECTION:=net
  CATEGORY:=Network
  SUBMENU:=VPN
  TITLE:=Zero config VPN
  URL:=https://tailscale.com
  DEPENDS:=$(GO_ARCH_DEPENDS) +ca-bundle +kmod-tun
  PROVIDES:=tailscaled
endef

define Package/tailscale/description
  It creates a secure network between your servers, computers,
  and cloud instances. Even when separated by firewalls or subnets.
endef

define Package/tailscale/conffiles
/etc/config/tailscale
/etc/tailscale/
endef

define Package/tailscale/install
	$(INSTALL_DIR) $(1)/usr/sbin $(1)/etc/init.d $(1)/etc/config
	$(INSTALL_BIN) $(GO_PKG_BUILD_BIN_DIR)/tailscaled $(1)/usr/sbin
	$(LN) tailscaled $(1)/usr/sbin/tailscale
	$(INSTALL_BIN) ./files//tailscale.init $(1)/etc/init.d/tailscale
	$(INSTALL_DATA) ./files//tailscale.conf $(1)/etc/config/tailscale
endef

$(eval $(call BuildPackage,tailscale))
