const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withDangerousMod,
  withMainActivity,
  withMainApplication,
} = require('@expo/config-plugins');

const moduleSource = fs.readFileSync(
  path.join(__dirname, 'DesktopVolumeKeysModule.kt'),
  'utf8',
);

const dispatchKeyEvent = `
  override fun dispatchKeyEvent(event: KeyEvent): Boolean {
    val isVolumeKey = event.keyCode == KeyEvent.KEYCODE_VOLUME_UP ||
      event.keyCode == KeyEvent.KEYCODE_VOLUME_DOWN
    val reactContext = if (DesktopVolumeKeysModule.enabled && isVolumeKey) {
      (application as? ReactApplication)?.reactHost?.currentReactContext
    } else {
      null
    }
    if (reactContext != null) {
      if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
        val direction = if (event.keyCode == KeyEvent.KEYCODE_VOLUME_UP) "up" else "down"
        reactContext
          .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
          ?.emit("DesktopVolumeKey", direction)
      }
      return true
    }
    return super.dispatchKeyEvent(event)
  }
`;

function withDesktopVolumeKeys(config) {
  config = withAndroidManifest(config, (config) => {
    const manifest = config.modResults.manifest;
    const permissions = manifest['uses-permission'] || [];
    const permissionNames = new Set(permissions.map((permission) => permission.$['android:name']));
    [
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
      'android.permission.POST_NOTIFICATIONS',
    ].forEach((name) => {
      if (!permissionNames.has(name)) {
        permissions.push({ $: { 'android:name': name } });
      }
    });
    manifest['uses-permission'] = permissions;

    const application = manifest.application?.[0];
    if (!application) throw new Error('Could not register playback controls service');
    const services = application.service || [];
    const serviceName = '.DesktopMediaControlsService';
    const service = services.find((item) => item.$['android:name'] === serviceName);
    if (service) {
      service.$['android:foregroundServiceType'] = 'mediaPlayback';
      service.$['android:exported'] = 'false';
    } else {
      services.push({
        $: {
          'android:name': serviceName,
          'android:exported': 'false',
          'android:foregroundServiceType': 'mediaPlayback',
        },
      });
    }
    application.service = services;
    return config;
  });

  config = withMainActivity(config, (config) => {
    let source = config.modResults.contents;
    if (!source.includes('DesktopVolumeKeysModule.enabled')) {
      source = source.replace(
        'import android.os.Bundle',
        'import android.os.Bundle\nimport android.view.KeyEvent',
      );
      source = source.replace(
        'import com.facebook.react.ReactActivity\n',
        'import com.facebook.react.ReactApplication\nimport com.facebook.react.ReactActivity\nimport com.facebook.react.modules.core.DeviceEventManagerModule\n',
      );
      const marker = '  override fun getMainComponentName(): String = "main"\n';
      if (!source.includes(marker)) {
        throw new Error('Could not add hardware volume key support to MainActivity');
      }
      source = source.replace(marker, marker + dispatchKeyEvent + '\n');
    }
    config.modResults.contents = source;
    return config;
  });

  config = withMainApplication(config, (config) => {
    let source = config.modResults.contents;
    if (!source.includes('add(DesktopVolumeKeysPackage())')) {
      const marker = 'PackageList(this).packages.apply {';
      if (!source.includes(marker)) {
        throw new Error('Could not register hardware volume keys in MainApplication');
      }
      source = source.replace(marker, `${marker}\n          add(DesktopVolumeKeysPackage())`);
    }
    config.modResults.contents = source;
    return config;
  });

  return withDangerousMod(config, [
    'android',
    async (config) => {
      const modulePath = path.join(
        config.modRequest.platformProjectRoot,
        'app/src/main/java/com/senkop/ytmremote/DesktopVolumeKeysModule.kt',
      );
      fs.mkdirSync(path.dirname(modulePath), { recursive: true });
      fs.writeFileSync(modulePath, moduleSource);
      return config;
    },
  ]);
}

module.exports = withDesktopVolumeKeys;
