package io.github.jsndz.argus

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.unit.dp
import io.github.jsndz.argus.media.ImportResult
import io.github.jsndz.argus.media.MediaItem
import io.github.jsndz.argus.media.MediaStoreManager
import io.github.jsndz.argus.network.NetworkDiscovery
import io.github.jsndz.argus.service.ArgusHostService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme(colorScheme = darkColorScheme()) {
                Surface(modifier = Modifier.fillMaxSize()) {
                    ArgusHostScreen()
                }
            }
        }
    }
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
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text("Argus Host", style = MaterialTheme.typography.headlineMedium)

        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        if (hostState.isHosting) "Hosting Active" else "Hosting Stopped",
                        style = MaterialTheme.typography.titleMedium
                    )
                    Button(onClick = {
                        if (hostState.isHosting) ArgusHostService.stopHosting(context)
                        else startHostingWithPermissions()
                    }) {
                        Text(if (hostState.isHosting) "Stop Hosting" else "Start Hosting")
                    }
                }
                if (hostState.isHosting) {
                    Text("Watch URL: ${hostState.watchUrl}", style = MaterialTheme.typography.bodyMedium)
                    Button(onClick = { clipboard.setText(AnnotatedString(hostState.watchUrl)) }) {
                        Text("Copy Watch Link")
                    }
                }
                hostState.error?.let {
                    Text(it, color = MaterialTheme.colorScheme.error)
                }
            }
        }

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = { picker.launch(arrayOf("video/mp4")) }) {
                Text("Add MP4 Video")
            }
            OutlinedButton(onClick = { showDiagnostics = !showDiagnostics }) {
                Text(if (showDiagnostics) "Hide Diagnostics" else "Diagnostics")
            }
        }

        importProgress?.let {
            LinearProgressIndicator(progress = { it }, modifier = Modifier.fillMaxWidth())
        }
        statusMessage?.let {
            Text(it, style = MaterialTheme.typography.bodySmall)
        }

        if (showDiagnostics) {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    val candidates = NetworkDiscovery.listCandidates()
                    Text("Detected Interfaces: ${candidates.joinToString { "${it.name}=${it.address}" }.ifEmpty { "None" }}")
                    Text("Bound Port: ${hostState.port}")
                }
            }
        }

        Text("Video Library (${mediaList.size})", style = MaterialTheme.typography.titleMedium)
        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(mediaList, key = { it.id }) { item: MediaItem ->
                Card(modifier = Modifier.fillMaxWidth()) {
                    Row(
                        modifier = Modifier.padding(12.dp).fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(item.originalName, style = MaterialTheme.typography.bodyLarge)
                            Text("${item.size / (1024 * 1024)} MB", style = MaterialTheme.typography.bodySmall)
                        }
                        val isLive = hostState.broadcastingFileId == item.id
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Button(
                                enabled = hostState.isHosting,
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
                            OutlinedButton(onClick = {
                                mediaStore.deleteById(item.id)
                                mediaList = mediaStore.getAll()
                            }) {
                                Text("Delete")
                            }
                        }
                    }
                }
            }
        }
    }
}
