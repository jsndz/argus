package io.github.jsndz.argus.network

import java.net.Inet4Address
import java.net.NetworkInterface

data class InterfaceCandidate(
    val name: String,
    val address: String,
    val score: Int
)

/**
 * Discovers actual non-loopback IPv4 interface addresses (Wi-Fi or hotspot)
 * without hardcoding a hotspot IP.
 */
object NetworkDiscovery {
    fun getActiveLanIp(): String {
        return listCandidates().firstOrNull()?.address ?: "127.0.0.1"
    }

    fun listCandidates(): List<InterfaceCandidate> {
        val candidates = mutableListOf<InterfaceCandidate>()
        val interfaces = try {
            NetworkInterface.getNetworkInterfaces()?.toList() ?: emptyList()
        } catch (_: Exception) {
            emptyList()
        }

        for (iface in interfaces) {
            if (!iface.isUp || iface.isLoopback || iface.isVirtual) continue
            val name = iface.name.lowercase()
            val score = when {
                name.startsWith("wlan") || name.startsWith("swlan") || name.startsWith("ap") -> 100
                name.startsWith("eth") || name.startsWith("rndis") -> 90
                name.startsWith("tun") || name.startsWith("vpn") -> 10
                else -> 50
            }
            for (addr in iface.inetAddresses) {
                if (addr is Inet4Address && !addr.isLoopbackAddress && !addr.isLinkLocalAddress) {
                    val host = addr.hostAddress ?: continue
                    candidates += InterfaceCandidate(iface.name, host, score)
                }
            }
        }
        return candidates.sortedByDescending { it.score }
    }
}
