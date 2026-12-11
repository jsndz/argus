package io.github.jsndz.argus

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import io.github.jsndz.argus.media.ImportResult
import io.github.jsndz.argus.media.MediaItem
import io.github.jsndz.argus.media.MediaStoreManager
import io.github.jsndz.argus.network.NetworkDiscovery
import io.github.jsndz.argus.service.ArgusHostService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private val ArgusObsidian = Color(0xFF09090B)
private val ArgusSurface = Color(0xFF111113)
private val ArgusSurfaceRaised = Color(0xFF18181B)
private val ArgusAccent = Color(0xFFA3E635)
private val ArgusAccentInk = Color(0xFF09090B)
private val ArgusHealthy = Color(0xFF86EFAC)
private val ArgusText = Color(0xFFFAFAFA)
private val ArgusMuted = Color(0xFFA1A1AA)
private val ArgusBorder = Color(0xFF27272A)

private val ArgusColorScheme = darkColorScheme(
    primary = ArgusAccent,
    onPrimary = ArgusAccentInk,
    background = ArgusObsidian,
    onBackground = ArgusText,
    surface = ArgusSurface,
    onSurface = ArgusText,
    surfaceVariant = ArgusSurfaceRaised,
    onSurfaceVariant = ArgusMuted,
    error = Color(0xFFEF4444)
)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme(colorScheme = ArgusColorScheme) {
                Surface(
                    modifier = Modifier.fillMaxSize(),
                    color = ArgusObsidian
                ) {
                    ArgusHostScreen()
                }
            }
        }
    }
}

private fun generateQrBitmap(content: String, sizePx: Int = 360): Bitmap? = try {
    val matrix = QRCodeWriter().encode(content, BarcodeFormat.QR_CODE, sizePx, sizePx)
    Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.RGB_565).apply {
        for (x in 0 until sizePx) {
            for (y in 0 until sizePx) {
                setPixel(
                    x, y,
                    if (matrix.get(x, y)) android.graphics.Color.BLACK else android.graphics.Color.WHITE
                )
            }
        }
    }
} catch (_: Exception) {
    null
}

@Composable
fun ArgusHostScreen() {
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val scope = rememberCoroutineScope()
    val mediaStore = remember { MediaStoreManager(context) }
    val hostState by ArgusHostService.state.collectAsState()

    var mediaList by remember { mutableStateOf(mediaStore.getAll()) }
    var importProgress by remember { mutableStateOf<Float?>(null) }
    var statusMessage by remember { mutableStateOf<String?>(null) }
    var showDiagnostics by remember { mutableStateOf(false) }

    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) {
        ArgusHostService.startHosting(context)
    }

    val startHostingWithPermissions = {
        val needed = mutableListOf<String>()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                needed += Manifest.permission.POST_NOTIFICATIONS
            }
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.NEARBY_WIFI_DEVICES) != PackageManager.PERMISSION_GRANTED) {
                needed += Manifest.permission.NEARBY_WIFI_DEVICES
            }
        }
        if (needed.isNotEmpty()) {
            permissionLauncher.launch(needed.toTypedArray())
        } else {
            ArgusHostService.startHosting(context)
        }
    }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            scope.launch {
                importProgress = 0.05f
                statusMessage = null
                val result = withContext(Dispatchers.IO) {
                    mediaStore.importFromUri(uri) { p -> importProgress = p }
                }
                importProgress = null
                when (result) {
                    is ImportResult.Success -> {
                        mediaList = mediaStore.getAll()
                        statusMessage = "Imported ${result.item.originalName}"
                    }
                    is ImportResult.Error -> {
                        statusMessage = result.message
                    }
                }
            }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .statusBarsPadding()
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        // App Top Bar
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .background(ArgusAccent)
                        .padding(horizontal = 10.dp, vertical = 4.dp)
                ) {
                    Text(
                        "ARGUS",
                        color = ArgusAccentInk,
                        fontWeight = FontWeight.ExtraBold,
                        style = MaterialTheme.typography.labelMedium
                    )
                }
                Text(
                    "Host",
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.Bold,
                    color = ArgusText
                )
            }

            Surface(
                shape = RoundedCornerShape(999.dp),
                color = if (hostState.isHosting) ArgusHealthy.copy(alpha = 0.14f) else ArgusSurfaceRaised,
                border = BorderStroke(
                    1.dp,
                    if (hostState.isHosting) ArgusHealthy.copy(alpha = 0.4f) else ArgusBorder
                )
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(7.dp)
                            .clip(CircleShape)
                            .background(if (hostState.isHosting) ArgusHealthy else ArgusMuted)
                    )
                    Text(
                        if (hostState.isHosting) "LIVE" else "OFFLINE",
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.Bold,
                        color = if (hostState.isHosting) ArgusHealthy else ArgusMuted
                    )
                }
            }
        }

        // Hosting & QR Card
        Card(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(14.dp),
            colors = CardDefaults.cardColors(containerColor = ArgusSurface),
            border = BorderStroke(1.dp, if (hostState.isHosting) ArgusAccent.copy(alpha = 0.35f) else ArgusBorder)
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            if (hostState.isHosting) "Sharing on Wi-Fi / Hotspot" else "Ready to share",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.SemiBold
                        )
                        Text(
                            if (hostState.isHosting) hostState.watchUrl else "Start hosting so nearby browsers can connect",
                            style = MaterialTheme.typography.bodySmall,
                            fontFamily = if (hostState.isHosting) FontFamily.Monospace else FontFamily.Default,
                            color = if (hostState.isHosting) ArgusAccent else ArgusMuted,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                    Spacer(Modifier.width(8.dp))
                    Button(
                        shape = RoundedCornerShape(10.dp),
                        colors = if (hostState.isHosting) {
                            ButtonDefaults.buttonColors(containerColor = Color(0xFF7F1D1D), contentColor = Color(0xFFFCA5A5))
                        } else {
                            ButtonDefaults.buttonColors(containerColor = ArgusAccent, contentColor = ArgusAccentInk)
                        },
                        onClick = {
                            if (hostState.isHosting) ArgusHostService.stopHosting(context)
                            else startHostingWithPermissions()
                        }
                    ) {
                        Text(if (hostState.isHosting) "Stop" else "Start Hosting", fontWeight = FontWeight.SemiBold)
                    }
                }

                if (hostState.isHosting) {
                    val qrBitmap = remember(hostState.watchUrl) { generateQrBitmap(hostState.watchUrl) }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(14.dp)
                    ) {
                        qrBitmap?.let { bmp ->
                            Box(
                                modifier = Modifier
                                    .size(96.dp)
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(Color.White)
                                    .padding(6.dp)
                            ) {
                                Image(
                                    bitmap = bmp.asImageBitmap(),
                                    contentDescription = "Viewer QR Code",
                                    modifier = Modifier.fillMaxSize()
                                )
                            }
                        }
                        Column(
                            modifier = Modifier.weight(1f),
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Text(
                                "Scan to watch in any phone browser",
                                style = MaterialTheme.typography.bodySmall,
                                color = ArgusMuted
                            )
                            OutlinedButton(
                                shape = RoundedCornerShape(10.dp),
                                border = BorderStroke(1.dp, ArgusBorder),
                                onClick = {
                                    clipboard.setText(AnnotatedString(hostState.watchUrl))
                                    statusMessage = "Copied watch link"
                                }
                            ) {
                                Text("Copy Watch Link")
                            }
                        }
                    }
                }

                hostState.error?.let {
                    Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                }
            }
        }

        // Actions Row
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Button(
                modifier = Modifier.weight(1f),
                shape = RoundedCornerShape(10.dp),
                colors = ButtonDefaults.buttonColors(containerColor = ArgusSurfaceRaised, contentColor = ArgusText),
                onClick = { picker.launch(arrayOf("video/mp4")) }
            ) {
                Text("Add MP4 Video")
            }
            OutlinedButton(
                shape = RoundedCornerShape(10.dp),
                border = BorderStroke(1.dp, ArgusBorder),
                onClick = { showDiagnostics = !showDiagnostics }
            ) {
                Text(if (showDiagnostics) "Hide Info" else "Network Info")
            }
        }

        importProgress?.let {
            LinearProgressIndicator(
                progress = { it },
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(4.dp)),
                color = ArgusAccent
            )
        }
        statusMessage?.let {
            Text(it, style = MaterialTheme.typography.bodySmall, color = ArgusAccent)
        }

        if (showDiagnostics) {
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(12.dp),
                colors = CardDefaults.cardColors(containerColor = ArgusSurfaceRaised),
                border = BorderStroke(1.dp, ArgusBorder)
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    val candidates = NetworkDiscovery.listCandidates()
                    Text(
                        "Interfaces: ${candidates.joinToString { "${it.name}=${it.address}" }.ifEmpty { "None" }}",
                        style = MaterialTheme.typography.bodySmall,
                        fontFamily = FontFamily.Monospace,
                        color = ArgusMuted
                    )
                    Text(
                        "Bound Port: ${hostState.port}",
                        style = MaterialTheme.typography.bodySmall,
                        fontFamily = FontFamily.Monospace,
                        color = ArgusMuted
                    )
                }
            }
        }

        Text(
            "Video Library (${mediaList.size})",
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.SemiBold
        )

        LazyColumn(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            items(mediaList, key = { it.id }) { item: MediaItem ->
                val isLive = hostState.broadcastingFileId == item.id
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp),
                    colors = CardDefaults.cardColors(containerColor = ArgusSurface),
                    border = BorderStroke(1.dp, if (isLive) ArgusHealthy.copy(alpha = 0.45f) else ArgusBorder)
                ) {
                    Row(
                        modifier = Modifier.padding(14.dp).fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                item.originalName,
                                style = MaterialTheme.typography.bodyLarge,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                "${item.size / (1024 * 1024)} MB · H.264/AAC MP4",
                                style = MaterialTheme.typography.bodySmall,
                                color = ArgusMuted
                            )
                        }
                        Spacer(Modifier.width(8.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Button(
                                enabled = hostState.isHosting,
                                shape = RoundedCornerShape(8.dp),
                                colors = if (isLive) {
                                    ButtonDefaults.buttonColors(containerColor = ArgusHealthy, contentColor = ArgusAccentInk)
                                } else {
                                    ButtonDefaults.buttonColors(containerColor = ArgusAccent, contentColor = ArgusAccentInk)
                                },
                                onClick = {
                                    val intent = Intent(context, ArgusHostService::class.java).apply {
                                        action = if (isLive) ArgusHostService.ACTION_BROADCAST_STOP
                                        else ArgusHostService.ACTION_BROADCAST_START
                                        putExtra(ArgusHostService.EXTRA_FILE_ID, item.id)
                                    }
                                    context.startService(intent)
                                }
                            ) {
                                Text(if (isLive) "Stop" else "Broadcast")
                            }
                            OutlinedButton(
                                shape = RoundedCornerShape(8.dp),
                                border = BorderStroke(1.dp, ArgusBorder),
                                onClick = {
                                    mediaStore.deleteById(item.id)
                                    mediaList = mediaStore.getAll()
                                }
                            ) {
                                Text("Delete")
                            }
                        }
                    }
                }
            }
        }
    }
}
