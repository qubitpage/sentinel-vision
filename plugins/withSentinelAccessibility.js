const { AndroidConfig, withAndroidManifest, withDangerousMod } = require("expo/config-plugins");
const fs = require("fs");
const path = require("path");

const PACKAGE_NAME = "com.qubitdev.sentinelvision";
const SERVICE_CLASS = "com.qubitdev.sentinelvision.accessibility.SentinelAccessibilityService";

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function writeFile(filePath, contents) {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, contents, "utf8");
}

function addAccessibilityService(androidManifest) {
  const mainApplication = AndroidConfig.Manifest.getMainApplicationOrThrow(androidManifest);
  mainApplication.service = mainApplication.service || [];
  const services = mainApplication.service;
  const existing = services.find((service) => service.$?.["android:name"] === SERVICE_CLASS);
  const serviceConfig = {
    $: {
      "android:name": SERVICE_CLASS,
      "android:permission": "android.permission.BIND_ACCESSIBILITY_SERVICE",
      "android:exported": "true",
      "android:label": "Sentinel Vision Control",
    },
    "intent-filter": [
      {
        action: [{ $: { "android:name": "android.accessibilityservice.AccessibilityService" } }],
      },
    ],
    "meta-data": [
      {
        $: {
          "android:name": "android.accessibilityservice",
          "android:resource": "@xml/sentinel_accessibility_service",
        },
      },
    ],
  };
  if (existing) Object.assign(existing, serviceConfig);
  else services.push(serviceConfig);
}

function patchMainApplication(projectRoot) {
  const javaPath = path.join(projectRoot, "android", "app", "src", "main", "java", "com", "qubitdev", "sentinelvision", "MainApplication.java");
  const ktPath = path.join(projectRoot, "android", "app", "src", "main", "java", "com", "qubitdev", "sentinelvision", "MainApplication.kt");
  if (fs.existsSync(javaPath)) {
    let source = fs.readFileSync(javaPath, "utf8");
    if (!source.includes("SentinelAccessibilityPackage")) {
      source = source.replace(/package com\.qubitdev\.sentinelvision;\n/, "package com.qubitdev.sentinelvision;\n\nimport com.qubitdev.sentinelvision.accessibility.SentinelAccessibilityPackage;\n");
      source = source.replace(/return packages;|return PackageList\(this\)\.packages;/, "packages.add(new SentinelAccessibilityPackage());\n          return packages;");
      if (!source.includes("packages.add(new SentinelAccessibilityPackage())")) {
        source = source.replace(/List<ReactPackage> packages = new PackageList\(this\)\.getPackages\(\);/, "List<ReactPackage> packages = new PackageList(this).getPackages();\n          packages.add(new SentinelAccessibilityPackage());");
      }
      fs.writeFileSync(javaPath, source, "utf8");
    }
  }
  if (fs.existsSync(ktPath)) {
    let source = fs.readFileSync(ktPath, "utf8");
    if (!source.includes("SentinelAccessibilityPackage")) {
      source = source.replace(/package com\.qubitdev\.sentinelvision\n/, "package com.qubitdev.sentinelvision\n\nimport com.qubitdev.sentinelvision.accessibility.SentinelAccessibilityPackage\n");
      source = source.replace(/return packages/, "packages.add(SentinelAccessibilityPackage())\n          return packages");
      fs.writeFileSync(ktPath, source, "utf8");
    }
  }
}

function patchStrings(projectRoot) {
  const stringsPath = path.join(projectRoot, "android", "app", "src", "main", "res", "values", "strings.xml");
  if (!fs.existsSync(stringsPath)) {
    writeFile(stringsPath, `<resources>\n  <string name="app_name">Sentinel Vision</string>\n  <string name="sentinel_accessibility_description">Allows Sentinel Vision to read visible screen text and perform requested taps, scrolling, navigation buttons, and text entry for accessibility.</string>\n</resources>\n`);
    return;
  }
  let source = fs.readFileSync(stringsPath, "utf8");
  if (!source.includes("sentinel_accessibility_description")) {
    source = source.replace(
      /<\/resources>/,
      `  <string name="sentinel_accessibility_description">Allows Sentinel Vision to read visible screen text and perform requested taps, scrolling, navigation buttons, and text entry for accessibility.</string>\n</resources>`
    );
    fs.writeFileSync(stringsPath, source, "utf8");
  }
}

function withSentinelAccessibility(config) {
  config = withAndroidManifest(config, (mod) => {
    addAccessibilityService(mod.modResults);
    return mod;
  });

  return withDangerousMod(config, ["android", (mod) => {
    const projectRoot = mod.modRequest.projectRoot;
    const androidRoot = path.join(projectRoot, "android", "app", "src", "main");
    const javaRoot = path.join(androidRoot, "java", "com", "qubitdev", "sentinelvision", "accessibility");
    const resXmlRoot = path.join(androidRoot, "res", "xml");

    writeFile(path.join(resXmlRoot, "sentinel_accessibility_service.xml"), ACCESSIBILITY_XML);
    writeFile(path.join(javaRoot, "SentinelAccessibilityPackage.java"), ACCESSIBILITY_PACKAGE_JAVA);
    writeFile(path.join(javaRoot, "SentinelAccessibilityModule.java"), ACCESSIBILITY_MODULE_JAVA);
    writeFile(path.join(javaRoot, "SentinelAccessibilityService.java"), ACCESSIBILITY_SERVICE_JAVA);
    patchMainApplication(projectRoot);
    patchStrings(projectRoot);
    return mod;
  }]);
}

const ACCESSIBILITY_XML = `<?xml version="1.0" encoding="utf-8"?>
<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:accessibilityEventTypes="typeAllMask"
    android:accessibilityFeedbackType="feedbackSpoken"
    android:accessibilityFlags="flagReportViewIds|flagRetrieveInteractiveWindows|flagIncludeNotImportantViews|flagRequestEnhancedWebAccessibility"
    android:canPerformGestures="true"
    android:canRetrieveWindowContent="true"
    android:canTakeScreenshot="false"
    android:description="@string/sentinel_accessibility_description"
    android:notificationTimeout="80"
    android:packageNames="" />
`;

const ACCESSIBILITY_PACKAGE_JAVA = `package ${PACKAGE_NAME}.accessibility;

import com.facebook.react.ReactPackage;
import com.facebook.react.bridge.NativeModule;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.uimanager.ViewManager;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

public class SentinelAccessibilityPackage implements ReactPackage {
  @Override
  public List<NativeModule> createNativeModules(ReactApplicationContext reactContext) {
    List<NativeModule> modules = new ArrayList<>();
    modules.add(new SentinelAccessibilityModule(reactContext));
    return modules;
  }

  @Override
  public List<ViewManager> createViewManagers(ReactApplicationContext reactContext) {
    return Collections.emptyList();
  }
}
`;

const ACCESSIBILITY_MODULE_JAVA = `package ${PACKAGE_NAME}.accessibility;

import android.content.ComponentName;
import android.content.Intent;
import android.provider.Settings;
import android.text.TextUtils;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;

public class SentinelAccessibilityModule extends ReactContextBaseJavaModule {
  private final ReactApplicationContext context;

  public SentinelAccessibilityModule(ReactApplicationContext reactContext) {
    super(reactContext);
    context = reactContext;
  }

  @Override
  public String getName() {
    return "SentinelAccessibility";
  }

  @ReactMethod
  public void openSettings(Promise promise) {
    try {
      Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      context.startActivity(intent);
      promise.resolve(true);
    } catch (Exception error) {
      promise.reject("ACCESSIBILITY_SETTINGS_FAILED", error);
    }
  }

  @ReactMethod
  public void getStatus(Promise promise) {
    WritableMap map = Arguments.createMap();
    boolean enabled = isServiceEnabled();
    SentinelAccessibilityService service = SentinelAccessibilityService.getInstance();
    map.putBoolean("enabled", enabled && service != null);
    map.putBoolean("configured", enabled);
    map.putString("lastScreenText", service != null ? service.getLastScreenText() : "");
    promise.resolve(map);
  }

  @ReactMethod
  public void performAction(String action, String argument, Promise promise) {
    SentinelAccessibilityService service = SentinelAccessibilityService.getInstance();
    if (!isServiceEnabled() || service == null) {
      promise.reject("ACCESSIBILITY_NOT_ENABLED", "Enable Sentinel Vision Control in Android Accessibility settings, then retry.");
      return;
    }
    service.performCommand(action, argument == null ? "" : argument, promise);
  }

  private boolean isServiceEnabled() {
    String expected = new ComponentName(context, SentinelAccessibilityService.class).flattenToString();
    String enabledServices = Settings.Secure.getString(context.getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
    if (TextUtils.isEmpty(enabledServices)) return false;
    TextUtils.SimpleStringSplitter splitter = new TextUtils.SimpleStringSplitter(':');
    splitter.setString(enabledServices);
    while (splitter.hasNext()) {
      if (expected.equalsIgnoreCase(splitter.next())) return true;
    }
    return false;
  }
}
`;

const ACCESSIBILITY_SERVICE_JAVA = `package ${PACKAGE_NAME}.accessibility;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.content.Intent;
import android.os.Bundle;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.WritableMap;
import java.util.ArrayDeque;
import java.util.Locale;

public class SentinelAccessibilityService extends AccessibilityService {
  private static SentinelAccessibilityService instance;
  private String lastScreenText = "";

  public static SentinelAccessibilityService getInstance() {
    return instance;
  }

  @Override
  protected void onServiceConnected() {
    super.onServiceConnected();
    instance = this;
    AccessibilityServiceInfo info = getServiceInfo();
    info.flags |= AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS;
    info.flags |= AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS;
    info.flags |= AccessibilityServiceInfo.FLAG_INCLUDE_NOT_IMPORTANT_VIEWS;
    info.eventTypes = AccessibilityEvent.TYPES_ALL_MASK;
    info.feedbackType = AccessibilityServiceInfo.FEEDBACK_SPOKEN;
    info.notificationTimeout = 80;
    setServiceInfo(info);
  }

  @Override
  public void onAccessibilityEvent(AccessibilityEvent event) {
    AccessibilityNodeInfo root = getRootInActiveWindow();
    if (root != null) {
      lastScreenText = collectScreenText(root, 1200);
      root.recycle();
    }
  }

  @Override
  public void onInterrupt() {}

  @Override
  public boolean onUnbind(Intent intent) {
    instance = null;
    return super.onUnbind(intent);
  }

  public String getLastScreenText() {
    AccessibilityNodeInfo root = getRootInActiveWindow();
    if (root != null) {
      lastScreenText = collectScreenText(root, 1200);
      root.recycle();
    }
    return lastScreenText == null ? "" : lastScreenText;
  }

  public void performCommand(String action, String argument, Promise promise) {
    String normalized = action == null ? "" : action.toLowerCase(Locale.US);
    try {
      switch (normalized) {
        case "read_screen":
          resolveText(promise, getLastScreenText());
          return;
        case "back":
          resolveBool(promise, performGlobalAction(GLOBAL_ACTION_BACK), "back");
          return;
        case "home":
          resolveBool(promise, performGlobalAction(GLOBAL_ACTION_HOME), "home");
          return;
        case "recents":
          resolveBool(promise, performGlobalAction(GLOBAL_ACTION_RECENTS), "recents");
          return;
        case "notifications":
          resolveBool(promise, performGlobalAction(GLOBAL_ACTION_NOTIFICATIONS), "notifications");
          return;
        case "quick_settings":
          resolveBool(promise, performGlobalAction(GLOBAL_ACTION_QUICK_SETTINGS), "quick settings");
          return;
        case "scroll_forward":
          resolveBool(promise, performScroll(true), "scroll forward");
          return;
        case "scroll_backward":
          resolveBool(promise, performScroll(false), "scroll backward");
          return;
        case "click_text":
          resolveBool(promise, clickByText(argument), "click " + argument);
          return;
        case "focus_text":
          resolveBool(promise, focusByText(argument), "focus " + argument);
          return;
        case "type_text":
          resolveBool(promise, typeText(argument), "type text");
          return;
        default:
          promise.reject("UNKNOWN_ACCESSIBILITY_ACTION", "Unsupported accessibility action: " + action);
      }
    } catch (Exception error) {
      promise.reject("ACCESSIBILITY_ACTION_FAILED", error);
    }
  }

  private void resolveBool(Promise promise, boolean ok, String label) {
    WritableMap result = Arguments.createMap();
    result.putBoolean("ok", ok);
    result.putString("action", label);
    result.putString("screenText", getLastScreenText());
    promise.resolve(result);
  }

  private void resolveText(Promise promise, String text) {
    WritableMap result = Arguments.createMap();
    result.putBoolean("ok", text != null && text.trim().length() > 0);
    result.putString("action", "read screen");
    result.putString("screenText", text == null ? "" : text);
    promise.resolve(result);
  }

  private boolean performScroll(boolean forward) {
    AccessibilityNodeInfo root = getRootInActiveWindow();
    if (root == null) return false;
    AccessibilityNodeInfo node = findScrollable(root);
    boolean ok = node != null && node.performAction(forward ? AccessibilityNodeInfo.ACTION_SCROLL_FORWARD : AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD);
    root.recycle();
    return ok;
  }

  private boolean clickByText(String text) {
    AccessibilityNodeInfo root = getRootInActiveWindow();
    if (root == null) return false;
    AccessibilityNodeInfo node = findByText(root, text);
    boolean ok = clickNode(node);
    root.recycle();
    return ok;
  }

  private boolean focusByText(String text) {
    AccessibilityNodeInfo root = getRootInActiveWindow();
    if (root == null) return false;
    AccessibilityNodeInfo node = findByText(root, text);
    boolean ok = node != null && node.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
    root.recycle();
    return ok;
  }

  private boolean typeText(String text) {
    AccessibilityNodeInfo root = getRootInActiveWindow();
    if (root == null) return false;
    AccessibilityNodeInfo target = findFocusedInput(root);
    if (target == null) target = findEditable(root);
    if (target == null) {
      root.recycle();
      return false;
    }
    Bundle args = new Bundle();
    args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text == null ? "" : text);
    boolean ok = target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
    root.recycle();
    return ok;
  }

  private boolean clickNode(AccessibilityNodeInfo node) {
    AccessibilityNodeInfo current = node;
    while (current != null) {
      if (current.isClickable() && current.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true;
      current = current.getParent();
    }
    return false;
  }

  private AccessibilityNodeInfo findByText(AccessibilityNodeInfo root, String target) {
    if (target == null || target.trim().isEmpty()) return null;
    String needle = target.toLowerCase(Locale.US).trim();
    ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
    queue.add(root);
    while (!queue.isEmpty()) {
      AccessibilityNodeInfo node = queue.removeFirst();
      String text = nodeText(node).toLowerCase(Locale.US);
      if (text.equals(needle) || text.contains(needle)) return node;
      for (int i = 0; i < node.getChildCount(); i++) {
        AccessibilityNodeInfo child = node.getChild(i);
        if (child != null) queue.add(child);
      }
    }
    return null;
  }

  private AccessibilityNodeInfo findScrollable(AccessibilityNodeInfo root) {
    ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
    queue.add(root);
    while (!queue.isEmpty()) {
      AccessibilityNodeInfo node = queue.removeFirst();
      if (node.isScrollable()) return node;
      for (int i = 0; i < node.getChildCount(); i++) {
        AccessibilityNodeInfo child = node.getChild(i);
        if (child != null) queue.add(child);
      }
    }
    return null;
  }

  private AccessibilityNodeInfo findFocusedInput(AccessibilityNodeInfo root) {
    AccessibilityNodeInfo focused = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
    if (focused != null && focused.isEditable()) return focused;
    return null;
  }

  private AccessibilityNodeInfo findEditable(AccessibilityNodeInfo root) {
    ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
    queue.add(root);
    while (!queue.isEmpty()) {
      AccessibilityNodeInfo node = queue.removeFirst();
      if (node.isEditable()) return node;
      for (int i = 0; i < node.getChildCount(); i++) {
        AccessibilityNodeInfo child = node.getChild(i);
        if (child != null) queue.add(child);
      }
    }
    return null;
  }

  private String collectScreenText(AccessibilityNodeInfo root, int maxChars) {
    StringBuilder builder = new StringBuilder();
    ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
    queue.add(root);
    while (!queue.isEmpty() && builder.length() < maxChars) {
      AccessibilityNodeInfo node = queue.removeFirst();
      String text = nodeText(node);
      if (!text.isEmpty()) {
        if (builder.length() > 0) builder.append(". ");
        builder.append(text);
      }
      for (int i = 0; i < node.getChildCount(); i++) {
        AccessibilityNodeInfo child = node.getChild(i);
        if (child != null) queue.add(child);
      }
    }
    return builder.toString();
  }

  private String nodeText(AccessibilityNodeInfo node) {
    CharSequence text = node.getText();
    CharSequence description = node.getContentDescription();
    String first = text == null ? "" : text.toString().trim();
    String second = description == null ? "" : description.toString().trim();
    if (!first.isEmpty()) return first;
    return second;
  }
}
`;

module.exports = withSentinelAccessibility;