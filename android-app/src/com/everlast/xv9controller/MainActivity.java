package com.everlast.xv9controller;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

public class MainActivity extends Activity {

    // Bluetooth SIG FTMS UUIDs matching firmware/xv9-bridge/src/main.cpp
    private static final UUID UUID_FTMS_SERVICE   = UUID.fromString("00001826-0000-1000-8000-00805f9b34fb");
    private static final UUID UUID_TREADMILL_DATA = UUID.fromString("00002acd-0000-1000-8000-00805f9b34fb");
    private static final UUID UUID_CONTROL_POINT  = UUID.fromString("00002ad9-0000-1000-8000-00805f9b34fb");
    private static final UUID UUID_FTMS_STATUS    = UUID.fromString("00002ada-0000-1000-8000-00805f9b34fb");
    private static final UUID UUID_CCCD           = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");

    private static final float MIN_SPEED = 1.0f;
    private static final float MAX_SPEED = 16.0f;
    private static final int   MIN_INC   = 0;
    private static final int   MAX_INC   = 12;
    private static final int   REQ_BLE_PERMS = 101;

    // Theme colors
    private static final int COL_BG        = 0xFF09090B;
    private static final int COL_SURFACE   = 0xFF141418;
    private static final int COL_SURFACE_2 = 0xFF1E1E24;
    private static final int COL_BORDER    = 0xFF27272F;
    private static final int COL_TEXT      = 0xFFFAFAFA;
    private static final int COL_MUTED     = 0xFFA1A1AA;
    private static final int COL_GREEN     = 0xFF22C55E;
    private static final int COL_GREEN_BG  = 0xFF102A1A;
    private static final int COL_RED       = 0xFFEF4444;
    private static final int COL_RED_BG    = 0xFF2D1215;
    private static final int COL_SKY       = 0xFF38BDF8;
    private static final int COL_SKY_BG    = 0xFF102533;
    private static final int COL_AMBER     = 0xFFF59E0B;
    private static final int COL_AMBER_BG  = 0xFF2C200C;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    // BLE state
    private BluetoothAdapter btAdapter;
    private BluetoothLeScanner bleScanner;
    private BluetoothGatt bluetoothGatt;
    private BluetoothGattCharacteristic ctrlChar;
    private boolean scanning = false;
    private boolean connected = false;
    private String connectedName = "Everlast-XV9-FTMS";

    // Serialized GATT operation queue
    private static class GattOp {
        final boolean isDescriptor;
        final BluetoothGattDescriptor descriptor;
        final BluetoothGattCharacteristic characteristic;
        final byte[] value;
        final int coalesceOpCode; // -1 = do not coalesce

        GattOp(BluetoothGattDescriptor d, byte[] v) {
            this.isDescriptor = true;
            this.descriptor = d;
            this.characteristic = null;
            this.value = v;
            this.coalesceOpCode = -1;
        }

        GattOp(BluetoothGattCharacteristic c, byte[] v, int coalesceOpCode) {
            this.isDescriptor = false;
            this.descriptor = null;
            this.characteristic = c;
            this.value = v;
            this.coalesceOpCode = coalesceOpCode;
        }
    }

    private final ArrayDeque<GattOp> gattQueue = new ArrayDeque<>();
    private boolean gattBusy = false;

    // Live treadmill state
    private float actualSpeed = 0.0f;
    private int   actualIncline = 0;
    private float targetSpeed = 0.0f;
    private int   targetIncline = 0;
    private int   distanceM = 0;
    private int   elapsedSec = 0;

    // UI references
    private TextView txtSubtitle;
    private Button   btnConnect;
    private TextView txtBanner;
    private TextView txtSpeed;
    private TextView txtRampHint;
    private TextView txtIncline;
    private TextView txtPace;
    private TextView txtDist;
    private TextView txtTime;
    private TextView txtSpdTarget;
    private TextView txtIncTarget;
    private Button   btnStart;
    private Button   btnStop;
    private Button   btnReset;
    private final List<Button> controlButtons = new ArrayList<>();
    private final List<Button> speedPresetBtns = new ArrayList<>();
    private final List<Button> incPresetBtns = new ArrayList<>();

    private Runnable bannerHideTask;
    private Runnable scanTimeoutTask;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setStatusBarColor(COL_BG);
        getWindow().setNavigationBarColor(COL_BG);

        BluetoothManager bm = (BluetoothManager) getSystemService(Context.BLUETOOTH_SERVICE);
        if (bm != null) btAdapter = bm.getAdapter();

        buildUi();
        updateUi();
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        stopScan();
        closeGatt();
    }

    // ------------------------------------------------------------------------
    // Programmatic Dark OLED UI
    // ------------------------------------------------------------------------
    private int dp(int v) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    private GradientDrawable roundedBox(int fill, int stroke, int radiusDp, int strokeDp) {
        GradientDrawable gd = new GradientDrawable();
        gd.setColor(fill);
        gd.setCornerRadius(dp(radiusDp));
        if (strokeDp > 0) gd.setStroke(dp(strokeDp), stroke);
        return gd;
    }

    private void buildUi() {
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(COL_BG);
        scroll.setFillViewport(true);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(14), dp(14), dp(14), dp(14));
        scroll.addView(root, new ScrollView.LayoutParams(
                ScrollView.LayoutParams.MATCH_PARENT, ScrollView.LayoutParams.WRAP_CONTENT));

        // 1. Top Bar
        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);

        LinearLayout titleCol = new LinearLayout(this);
        titleCol.setOrientation(LinearLayout.VERTICAL);
        TextView txtTitle = new TextView(this);
        txtTitle.setText("EVERLAST XV9");
        txtTitle.setTextColor(COL_TEXT);
        txtTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        txtTitle.setTypeface(Typeface.DEFAULT_BOLD);
        titleCol.addView(txtTitle);

        txtSubtitle = new TextView(this);
        txtSubtitle.setText("Tap Connect to pair");
        txtSubtitle.setTextColor(COL_MUTED);
        txtSubtitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        titleCol.addView(txtSubtitle);

        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        topBar.addView(titleCol, titleLp);

        btnConnect = new Button(this);
        btnConnect.setAllCaps(false);
        btnConnect.setText("Connect");
        btnConnect.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        btnConnect.setTypeface(Typeface.DEFAULT_BOLD);
        btnConnect.setPadding(dp(18), dp(8), dp(18), dp(8));
        btnConnect.setMinHeight(dp(42));
        btnConnect.setOnClickListener(v -> {
            v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
            onConnectClicked();
        });
        topBar.addView(btnConnect);
        root.addView(topBar, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        // 2. Alert Banner
        txtBanner = new TextView(this);
        txtBanner.setVisibility(View.GONE);
        txtBanner.setGravity(Gravity.CENTER);
        txtBanner.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        txtBanner.setTypeface(Typeface.DEFAULT_BOLD);
        txtBanner.setPadding(dp(12), dp(10), dp(12), dp(10));
        LinearLayout.LayoutParams bannerLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        bannerLp.topMargin = dp(10);
        root.addView(txtBanner, bannerLp);

        // 3. Telemetry HUD Card
        LinearLayout hud = new LinearLayout(this);
        hud.setOrientation(LinearLayout.VERTICAL);
        hud.setBackground(roundedBox(COL_SURFACE, COL_BORDER, 20, 1));
        hud.setPadding(dp(14), dp(16), dp(14), dp(14));
        LinearLayout.LayoutParams hudLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        hudLp.topMargin = dp(12);
        root.addView(hud, hudLp);

        LinearLayout speedHero = new LinearLayout(this);
        speedHero.setOrientation(LinearLayout.HORIZONTAL);
        speedHero.setGravity(Gravity.CENTER_HORIZONTAL | Gravity.BOTTOM);

        txtSpeed = new TextView(this);
        txtSpeed.setText("0.0");
        txtSpeed.setTextColor(COL_TEXT);
        txtSpeed.setTextSize(TypedValue.COMPLEX_UNIT_SP, 68);
        txtSpeed.setTypeface(Typeface.create("sans-serif-black", Typeface.BOLD));
        txtSpeed.setIncludeFontPadding(false);
        speedHero.addView(txtSpeed);

        TextView txtUnit = new TextView(this);
        txtUnit.setText(" km/h");
        txtUnit.setTextColor(COL_MUTED);
        txtUnit.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        txtUnit.setTypeface(Typeface.DEFAULT_BOLD);
        txtUnit.setPadding(dp(4), 0, 0, dp(8));
        speedHero.addView(txtUnit);
        hud.addView(speedHero);

        txtRampHint = new TextView(this);
        txtRampHint.setGravity(Gravity.CENTER);
        txtRampHint.setTextColor(COL_SKY);
        txtRampHint.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        txtRampHint.setTypeface(Typeface.DEFAULT_BOLD);
        txtRampHint.setPadding(0, dp(2), 0, dp(8));
        hud.addView(txtRampHint);

        View divider = new View(this);
        divider.setBackgroundColor(COL_BORDER);
        hud.addView(divider, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(1)));

        LinearLayout statsRow = new LinearLayout(this);
        statsRow.setOrientation(LinearLayout.HORIZONTAL);
        statsRow.setPadding(0, dp(10), 0, 0);
        txtIncline = addStatCell(statsRow, "INCLINE", "0");
        txtPace    = addStatCell(statsRow, "PACE", "--:--");
        txtDist    = addStatCell(statsRow, "DIST (KM)", "0.00");
        txtTime    = addStatCell(statsRow, "TIME", "00:00");
        hud.addView(statsRow, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        // 4. Speed Control Card
        LinearLayout spdCard = makeCard();
        txtSpdTarget = addCardHeader(spdCard, "SPEED (1.0 – 16.0 KM/H)", COL_SKY);

        LinearLayout spdStepRow = new LinearLayout(this);
        spdStepRow.setOrientation(LinearLayout.HORIZONTAL);
        addStepButton(spdStepRow, "-0.5", false, COL_BORDER, COL_TEXT, () -> adjustSpeed(-0.5f));
        addStepButton(spdStepRow, "-0.1", false, COL_BORDER, COL_TEXT, () -> adjustSpeed(-0.1f));
        addStepButton(spdStepRow, "+0.1", false, COL_SKY, 0xFFBAE6FD, () -> adjustSpeed(0.1f));
        addStepButton(spdStepRow, "+0.5", true,  COL_SKY, 0xFFBAE6FD, () -> adjustSpeed(0.5f));
        spdCard.addView(spdStepRow);

        LinearLayout spdPresetRow = new LinearLayout(this);
        spdPresetRow.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams prLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        prLp.topMargin = dp(8);
        int[] spdPresets = {2, 4, 6, 9, 12};
        for (int i = 0; i < spdPresets.length; i++) {
            final int val = spdPresets[i];
            Button b = addPresetButton(spdPresetRow, String.valueOf(val), i == spdPresets.length - 1,
                    () -> sendTargetSpeed((float) val));
            b.setTag(val);
            speedPresetBtns.add(b);
        }
        spdCard.addView(spdPresetRow, prLp);
        root.addView(spdCard, cardLayoutParams());

        // 5. Incline Control Card
        LinearLayout incCard = makeCard();
        txtIncTarget = addCardHeader(incCard, "INCLINE (LEVEL 0 – 12)", COL_AMBER);

        LinearLayout incStepRow = new LinearLayout(this);
        incStepRow.setOrientation(LinearLayout.HORIZONTAL);
        addStepButton(incStepRow, "− 1", false, COL_BORDER, COL_TEXT, () -> adjustIncline(-1));
        addStepButton(incStepRow, "+ 1", true,  COL_AMBER, 0xFFFDE68A, () -> adjustIncline(1));
        incCard.addView(incStepRow);

        LinearLayout incPresetRow = new LinearLayout(this);
        incPresetRow.setOrientation(LinearLayout.HORIZONTAL);
        int[] incPresets = {0, 3, 6, 9, 12};
        for (int i = 0; i < incPresets.length; i++) {
            final int val = incPresets[i];
            Button b = addPresetButton(incPresetRow, String.valueOf(val), i == incPresets.length - 1,
                    () -> sendTargetIncline(val));
            b.setTag(val);
            incPresetBtns.add(b);
        }
        incCard.addView(incPresetRow, prLp);
        root.addView(incCard, cardLayoutParams());

        // 6. Spacer
        View spacer = new View(this);
        root.addView(spacer, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(10), 1f));

        // 7. Bottom START / STOP Bar
        LinearLayout actionRow = new LinearLayout(this);
        actionRow.setOrientation(LinearLayout.HORIZONTAL);

        btnStart = new Button(this);
        btnStart.setText("START");
        btnStart.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        btnStart.setTypeface(Typeface.DEFAULT_BOLD);
        btnStart.setTextColor(0xFFBBF7D0);
        btnStart.setBackground(roundedBox(COL_GREEN_BG, COL_GREEN, 18, 2));
        btnStart.setOnClickListener(v -> {
            v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
            sendStart();
        });
        LinearLayout.LayoutParams startLp = new LinearLayout.LayoutParams(0, dp(68), 1f);
        startLp.rightMargin = dp(10);
        actionRow.addView(btnStart, startLp);

        btnStop = new Button(this);
        btnStop.setText("STOP");
        btnStop.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22);
        btnStop.setTypeface(Typeface.DEFAULT_BOLD);
        btnStop.setTextColor(Color.WHITE);
        btnStop.setBackground(roundedBox(COL_RED, COL_RED, 18, 2));
        btnStop.setOnClickListener(v -> {
            v.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
            sendStop();
        });
        LinearLayout.LayoutParams stopLp = new LinearLayout.LayoutParams(0, dp(68), 1.35f);
        actionRow.addView(btnStop, stopLp);
        root.addView(actionRow, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        // 8. Reset Stats Button
        btnReset = new Button(this);
        btnReset.setAllCaps(false);
        btnReset.setText("Reset Distance & Time");
        btnReset.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        btnReset.setTextColor(COL_MUTED);
        btnReset.setBackgroundColor(Color.TRANSPARENT);
        btnReset.setOnClickListener(v -> {
            v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
            sendReset();
        });
        LinearLayout.LayoutParams resetLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, dp(36));
        resetLp.gravity = Gravity.CENTER_HORIZONTAL;
        resetLp.topMargin = dp(4);
        root.addView(btnReset, resetLp);

        setContentView(scroll);
    }

    private LinearLayout.LayoutParams cardLayoutParams() {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(12);
        return lp;
    }

    private LinearLayout makeCard() {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackground(roundedBox(COL_SURFACE, COL_BORDER, 18, 1));
        card.setPadding(dp(12), dp(12), dp(12), dp(12));
        return card;
    }

    private TextView addCardHeader(LinearLayout card, String label, int accentColor) {
        LinearLayout hdr = new LinearLayout(this);
        hdr.setOrientation(LinearLayout.HORIZONTAL);
        hdr.setPadding(dp(2), 0, dp(2), dp(8));

        TextView left = new TextView(this);
        left.setText(label);
        left.setTextColor(COL_MUTED);
        left.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        left.setTypeface(Typeface.DEFAULT_BOLD);
        hdr.addView(left, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        TextView right = new TextView(this);
        right.setTextColor(accentColor);
        right.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        right.setTypeface(Typeface.DEFAULT_BOLD);
        hdr.addView(right);

        card.addView(hdr);
        return right;
    }

    private TextView addStatCell(LinearLayout row, String label, String initial) {
        LinearLayout cell = new LinearLayout(this);
        cell.setOrientation(LinearLayout.VERTICAL);
        cell.setGravity(Gravity.CENTER_HORIZONTAL);

        TextView lbl = new TextView(this);
        lbl.setText(label);
        lbl.setTextColor(COL_MUTED);
        lbl.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        lbl.setTypeface(Typeface.DEFAULT_BOLD);
        cell.addView(lbl);

        TextView val = new TextView(this);
        val.setText(initial);
        val.setTextColor(COL_TEXT);
        val.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        val.setTypeface(Typeface.DEFAULT_BOLD);
        cell.addView(val);

        row.addView(cell, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        return val;
    }

    private void addStepButton(LinearLayout row, String label, boolean last, int stroke, int textCol, Runnable action) {
        Button b = new Button(this);
        b.setAllCaps(false);
        b.setText(label);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setTextColor(textCol);
        b.setBackground(roundedBox(COL_SURFACE_2, stroke, 14, 1));
        b.setOnClickListener(v -> {
            v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
            action.run();
        });
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, dp(54), 1f);
        if (!last) lp.rightMargin = dp(8);
        row.addView(b, lp);
        controlButtons.add(b);
    }

    private Button addPresetButton(LinearLayout row, String label, boolean last, Runnable action) {
        Button b = new Button(this);
        b.setAllCaps(false);
        b.setText(label);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setTextColor(COL_TEXT);
        b.setBackground(roundedBox(COL_SURFACE_2, COL_BORDER, 12, 1));
        b.setOnClickListener(v -> {
            v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
            action.run();
        });
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, dp(42), 1f);
        if (!last) lp.rightMargin = dp(7);
        row.addView(b, lp);
        controlButtons.add(b);
        return b;
    }

    // ------------------------------------------------------------------------
    // UI State Updates
    // ------------------------------------------------------------------------
    private void showBanner(String msg, int bg, int border, int textCol, int autoHideMs) {
        mainHandler.post(() -> {
            if (bannerHideTask != null) mainHandler.removeCallbacks(bannerHideTask);
            if (msg == null || msg.isEmpty()) {
                txtBanner.setVisibility(View.GONE);
                return;
            }
            txtBanner.setText(msg);
            txtBanner.setTextColor(textCol);
            txtBanner.setBackground(roundedBox(bg, border, 12, 1));
            txtBanner.setVisibility(View.VISIBLE);
            if (autoHideMs > 0) {
                bannerHideTask = () -> txtBanner.setVisibility(View.GONE);
                mainHandler.postDelayed(bannerHideTask, autoHideMs);
            }
        });
    }

    private String formatPace(float kmh) {
        if (kmh < 0.5f) return "--:--";
        float minPerKm = 60.0f / kmh;
        int mins = (int) Math.floor(minPerKm);
        int secs = Math.round((minPerKm - mins) * 60.0f);
        if (secs == 60) { mins++; secs = 0; }
        return String.format(Locale.US, "%d:%02d", mins, secs);
    }

    private String formatTime(int sec) {
        int m = sec / 60;
        int s = sec % 60;
        return String.format(Locale.US, "%02d:%02d", m, s);
    }

    private void updateUi() {
        mainHandler.post(() -> {
            if (connected) {
                btnConnect.setText("Connected");
                btnConnect.setTextColor(0xFF86EFAC);
                btnConnect.setBackground(roundedBox(COL_GREEN_BG, COL_GREEN, 24, 1));
                txtSubtitle.setText(connectedName);
            } else if (scanning) {
                btnConnect.setText("Scanning...");
                btnConnect.setTextColor(0xFF7DD3FC);
                btnConnect.setBackground(roundedBox(COL_SKY_BG, COL_SKY, 24, 1));
                txtSubtitle.setText("Searching for Everlast-XV9-FTMS");
            } else {
                btnConnect.setText("Connect");
                btnConnect.setTextColor(COL_TEXT);
                btnConnect.setBackground(roundedBox(COL_SURFACE_2, COL_BORDER, 24, 1));
                txtSubtitle.setText("Tap Connect to pair");
            }

            txtSpeed.setText(String.format(Locale.US, "%.1f", actualSpeed));
            txtIncline.setText(String.valueOf(actualIncline));
            txtPace.setText(formatPace(actualSpeed));
            txtDist.setText(String.format(Locale.US, "%.2f", distanceM / 1000.0f));
            txtTime.setText(formatTime(elapsedSec));

            if (connected && Math.abs(targetSpeed - actualSpeed) >= 0.05f) {
                txtRampHint.setText(String.format(Locale.US, "Ramping to %.1f km/h...", targetSpeed));
            } else {
                txtRampHint.setText("");
            }

            txtSpdTarget.setText(connected && targetSpeed > 0f
                    ? String.format(Locale.US, "Target: %.1f", targetSpeed) : "");
            txtIncTarget.setText(connected ? ("Level " + targetIncline) : "");

            for (Button b : controlButtons) {
                b.setEnabled(connected);
                b.setAlpha(connected ? 1.0f : 0.35f);
            }
            btnStart.setEnabled(connected);
            btnStart.setAlpha(connected ? 1.0f : 0.35f);
            btnStop.setEnabled(connected);
            btnStop.setAlpha(connected ? 1.0f : 0.35f);

            boolean canReset = connected && actualSpeed < 0.05f;
            btnReset.setEnabled(canReset);
            btnReset.setAlpha(canReset ? 1.0f : 0.35f);

            for (Button b : speedPresetBtns) {
                int v = (Integer) b.getTag();
                boolean active = connected && Math.abs(targetSpeed - v) < 0.05f;
                b.setBackground(roundedBox(active ? COL_SKY_BG : COL_SURFACE_2,
                        active ? COL_SKY : COL_BORDER, 12, 1));
            }
            for (Button b : incPresetBtns) {
                int v = (Integer) b.getTag();
                boolean active = connected && targetIncline == v;
                b.setBackground(roundedBox(active ? COL_AMBER_BG : COL_SURFACE_2,
                        active ? COL_AMBER : COL_BORDER, 12, 1));
            }
        });
    }

    // ------------------------------------------------------------------------
    // BLE Permissions & Scanning
    // ------------------------------------------------------------------------
    private boolean hasBlePermissions() {
        if (Build.VERSION.SDK_INT >= 31) {
            return checkSelfPermission(Manifest.permission.BLUETOOTH_SCAN) == PackageManager.PERMISSION_GRANTED
                    && checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED;
        }
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private void requestBlePermissions() {
        if (Build.VERSION.SDK_INT >= 31) {
            requestPermissions(new String[]{
                    Manifest.permission.BLUETOOTH_SCAN,
                    Manifest.permission.BLUETOOTH_CONNECT
            }, REQ_BLE_PERMS);
        } else {
            requestPermissions(new String[]{
                    Manifest.permission.ACCESS_FINE_LOCATION
            }, REQ_BLE_PERMS);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_BLE_PERMS) {
            if (hasBlePermissions()) {
                startScan();
            } else {
                showBanner("Bluetooth permission is required to connect to the treadmill",
                        COL_RED_BG, COL_RED, 0xFFFCA5A5, 4500);
            }
        }
    }

    private void onConnectClicked() {
        if (connected) {
            closeGatt();
            showBanner("Disconnected", COL_AMBER_BG, COL_AMBER, 0xFFFCD34D, 2500);
            updateUi();
            return;
        }
        if (scanning) {
            stopScan();
            updateUi();
            return;
        }
        if (btAdapter == null || !btAdapter.isEnabled()) {
            showBanner("Please turn ON Bluetooth on your phone first", COL_RED_BG, COL_RED, 0xFFFCA5A5, 4000);
            return;
        }
        if (!hasBlePermissions()) {
            requestBlePermissions();
            return;
        }
        startScan();
    }

    @SuppressLint("MissingPermission")
    private void startScan() {
        bleScanner = btAdapter.getBluetoothLeScanner();
        if (bleScanner == null) {
            showBanner("BLE Scanner unavailable", COL_RED_BG, COL_RED, 0xFFFCA5A5, 3000);
            return;
        }
        scanning = true;
        showBanner("Scanning for Everlast-XV9-FTMS...", COL_SKY_BG, COL_SKY, 0xFF7DD3FC, 0);
        updateUi();

        ScanSettings settings = new ScanSettings.Builder()
                .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
                .build();
        bleScanner.startScan(null, settings, scanCallback);

        scanTimeoutTask = () -> {
            if (scanning) {
                stopScan();
                showBanner("Everlast-XV9-FTMS not found — make sure ESP32-S3 is powered",
                        COL_AMBER_BG, COL_AMBER, 0xFFFCD34D, 4500);
                updateUi();
            }
        };
        mainHandler.postDelayed(scanTimeoutTask, 12000);
    }

    @SuppressLint("MissingPermission")
    private void stopScan() {
        if (scanTimeoutTask != null) mainHandler.removeCallbacks(scanTimeoutTask);
        if (scanning && bleScanner != null) {
            try { bleScanner.stopScan(scanCallback); } catch (Exception ignored) {}
        }
        scanning = false;
    }

    private final ScanCallback scanCallback = new ScanCallback() {
        @SuppressLint("MissingPermission")
        @Override
        public void onScanResult(int callbackType, ScanResult result) {
            if (!scanning) return;
            BluetoothDevice dev = result.getDevice();
            String name = dev.getName();
            if (name == null && result.getScanRecord() != null) {
                name = result.getScanRecord().getDeviceName();
            }
            boolean hasFtms = false;
            if (result.getScanRecord() != null && result.getScanRecord().getServiceUuids() != null) {
                for (ParcelUuid pu : result.getScanRecord().getServiceUuids()) {
                    if (UUID_FTMS_SERVICE.equals(pu.getUuid())) {
                        hasFtms = true;
                        break;
                    }
                }
            }
            boolean nameMatch = name != null && (name.contains("XV9") || name.contains("Everlast"));
            if (hasFtms || nameMatch) {
                stopScan();
                connectedName = (name != null && !name.isEmpty()) ? name : "Everlast-XV9-FTMS";
                showBanner("Connecting to " + connectedName + "...", COL_SKY_BG, COL_SKY, 0xFF7DD3FC, 0);
                bluetoothGatt = dev.connectGatt(MainActivity.this, false, gattCallback, BluetoothDevice.TRANSPORT_LE);
            }
        }
    };

    @SuppressLint("MissingPermission")
    private void closeGatt() {
        connected = false;
        ctrlChar = null;
        gattQueue.clear();
        gattBusy = false;
        actualSpeed = 0f;
        targetSpeed = 0f;
        if (bluetoothGatt != null) {
            try { bluetoothGatt.disconnect(); } catch (Exception ignored) {}
            try { bluetoothGatt.close(); } catch (Exception ignored) {}
            bluetoothGatt = null;
        }
    }

    // ------------------------------------------------------------------------
    // GATT Callbacks & Serialized Queue
    // ------------------------------------------------------------------------
    private final BluetoothGattCallback gattCallback = new BluetoothGattCallback() {
        @SuppressLint("MissingPermission")
        @Override
        public void onConnectionStateChange(BluetoothGatt gatt, int status, int newState) {
            if (newState == BluetoothProfile.STATE_CONNECTED) {
                gatt.discoverServices();
            } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                closeGatt();
                showBanner("Disconnected from treadmill", COL_AMBER_BG, COL_AMBER, 0xFFFCD34D, 3500);
                updateUi();
            }
        }

        @SuppressLint("MissingPermission")
        @Override
        public void onServicesDiscovered(BluetoothGatt gatt, int status) {
            if (status != BluetoothGatt.GATT_SUCCESS) {
                closeGatt();
                showBanner("Service discovery failed", COL_RED_BG, COL_RED, 0xFFFCA5A5, 3500);
                updateUi();
                return;
            }
            BluetoothGattService ftms = gatt.getService(UUID_FTMS_SERVICE);
            if (ftms == null) {
                closeGatt();
                showBanner("FTMS service (0x1826) not found on device", COL_RED_BG, COL_RED, 0xFFFCA5A5, 4000);
                updateUi();
                return;
            }

            ctrlChar = ftms.getCharacteristic(UUID_CONTROL_POINT);
            BluetoothGattCharacteristic dataChar = ftms.getCharacteristic(UUID_TREADMILL_DATA);
            BluetoothGattCharacteristic statusChar = ftms.getCharacteristic(UUID_FTMS_STATUS);

            enqueueNotify(gatt, dataChar, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
            enqueueNotify(gatt, ctrlChar, BluetoothGattDescriptor.ENABLE_INDICATION_VALUE);
            enqueueNotify(gatt, statusChar, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);

            connected = true;
            enqueueControl(new byte[]{0x00}, -1); // Request Control
            showBanner("Connected to " + connectedName, COL_GREEN_BG, COL_GREEN, 0xFF86EFAC, 2500);
            updateUi();
        }

        @Override
        public void onDescriptorWrite(BluetoothGatt gatt, BluetoothGattDescriptor descriptor, int status) {
            gattBusy = false;
            drainQueue();
        }

        @Override
        public void onCharacteristicWrite(BluetoothGatt gatt, BluetoothGattCharacteristic characteristic, int status) {
            gattBusy = false;
            drainQueue();
        }

        @Override
        @SuppressWarnings("deprecation")
        public void onCharacteristicChanged(BluetoothGatt gatt, BluetoothGattCharacteristic characteristic) {
            if (Build.VERSION.SDK_INT < 33) {
                handleCharacteristicData(characteristic.getUuid(), characteristic.getValue());
            }
        }

        @Override
        public void onCharacteristicChanged(BluetoothGatt gatt, BluetoothGattCharacteristic characteristic, byte[] value) {
            handleCharacteristicData(characteristic.getUuid(), value);
        }
    };

    @SuppressLint("MissingPermission")
    private void enqueueNotify(BluetoothGatt gatt, BluetoothGattCharacteristic c, byte[] enableVal) {
        if (c == null) return;
        gatt.setCharacteristicNotification(c, true);
        BluetoothGattDescriptor cccd = c.getDescriptor(UUID_CCCD);
        if (cccd != null) {
            synchronized (gattQueue) {
                gattQueue.addLast(new GattOp(cccd, enableVal));
            }
            drainQueue();
        }
    }

    private void enqueueControl(byte[] payload, int coalesceOpCode) {
        if (!connected || ctrlChar == null) return;
        synchronized (gattQueue) {
            if (coalesceOpCode >= 0) {
                gattQueue.removeIf(op -> !op.isDescriptor && op.coalesceOpCode == coalesceOpCode);
            }
            gattQueue.addLast(new GattOp(ctrlChar, payload, coalesceOpCode));
        }
        drainQueue();
    }

    @SuppressLint("MissingPermission")
    @SuppressWarnings("deprecation")
    private void drainQueue() {
        GattOp next;
        synchronized (gattQueue) {
            if (gattBusy || gattQueue.isEmpty() || bluetoothGatt == null) return;
            next = gattQueue.pollFirst();
            gattBusy = true;
        }
        boolean ok;
        if (next.isDescriptor) {
            if (Build.VERSION.SDK_INT >= 33) {
                ok = bluetoothGatt.writeDescriptor(next.descriptor, next.value) == BluetoothStatusCodesCompat.SUCCESS;
            } else {
                next.descriptor.setValue(next.value);
                ok = bluetoothGatt.writeDescriptor(next.descriptor);
            }
        } else {
            if (Build.VERSION.SDK_INT >= 33) {
                ok = bluetoothGatt.writeCharacteristic(next.characteristic, next.value,
                        BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT) == BluetoothStatusCodesCompat.SUCCESS;
            } else {
                next.characteristic.setWriteType(BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT);
                next.characteristic.setValue(next.value);
                ok = bluetoothGatt.writeCharacteristic(next.characteristic);
            }
        }
        if (!ok) {
            gattBusy = false;
            mainHandler.postDelayed(this::drainQueue, 50);
        }
    }

    private static final class BluetoothStatusCodesCompat {
        static final int SUCCESS = 0;
    }

    // ------------------------------------------------------------------------
    // FTMS Telemetry Decoding & Commands
    // ------------------------------------------------------------------------
    private void handleCharacteristicData(UUID uuid, byte[] data) {
        if (data == null || data.length == 0) return;

        if (UUID_TREADMILL_DATA.equals(uuid) && data.length >= 13) {
            int spdRaw = (data[2] & 0xFF) | ((data[3] & 0xFF) << 8);
            int dist   = (data[4] & 0xFF) | ((data[5] & 0xFF) << 8) | ((data[6] & 0xFF) << 16);
            int incRaw = (short) ((data[7] & 0xFF) | ((data[8] & 0xFF) << 8));
            int elap   = (data[11] & 0xFF) | ((data[12] & 0xFF) << 8);

            actualSpeed   = spdRaw / 100.0f;
            actualIncline = Math.round(incRaw / 10.0f);
            distanceM     = dist;
            elapsedSec    = elap;

            if (actualSpeed < 0.05f && targetSpeed == 0f) {
                targetIncline = actualIncline;
            }
            updateUi();
        } else if (UUID_FTMS_STATUS.equals(uuid)) {
            int code = data[0] & 0xFF;
            if (code == 0x03) {
                targetSpeed = 0f;
                targetIncline = 0;
                showBanner("SAFETY KEY PULLED — Reinsert magnetic key to resume",
                        COL_RED_BG, COL_RED, 0xFFFCA5A5, 0);
            } else if (code == 0x05) {
                showBanner("Physical Console button pressed — BLE paused 5s",
                        COL_AMBER_BG, COL_AMBER, 0xFFFCD34D, 5000);
            } else if (code == 0x04) {
                showBanner("", 0, 0, 0, 0);
            } else if (code == 0x02) {
                targetSpeed = 0f;
                targetIncline = 0;
            }
            updateUi();
        } else if (UUID_CONTROL_POINT.equals(uuid) && data.length >= 3 && (data[0] & 0xFF) == 0x80) {
            int reqOp = data[1] & 0xFF;
            int resCode = data[2] & 0xFF;
            if (resCode == 0x04 && (reqOp == 0x02 || reqOp == 0x03 || reqOp == 0x07)) {
                showBanner("Command rejected — check Safety Key or Console override",
                        COL_AMBER_BG, COL_AMBER, 0xFFFCD34D, 3500);
            }
        }
    }

    private void adjustSpeed(float delta) {
        float base = (targetSpeed >= MIN_SPEED) ? targetSpeed : Math.max(MIN_SPEED, actualSpeed);
        sendTargetSpeed(base + delta);
    }

    private void sendTargetSpeed(float kmh) {
        float clamped = Math.round(Math.min(MAX_SPEED, Math.max(MIN_SPEED, kmh)) * 10.0f) / 10.0f;
        targetSpeed = clamped;
        int raw = Math.round(clamped * 100.0f);
        enqueueControl(new byte[]{0x02, (byte) (raw & 0xFF), (byte) ((raw >> 8) & 0xFF)}, 0x02);
        updateUi();
    }

    private void adjustIncline(int delta) {
        sendTargetIncline(targetIncline + delta);
    }

    private void sendTargetIncline(int lvl) {
        int clamped = Math.min(MAX_INC, Math.max(MIN_INC, lvl));
        targetIncline = clamped;
        int raw = clamped * 10;
        enqueueControl(new byte[]{0x03, (byte) (raw & 0xFF), (byte) ((raw >> 8) & 0xFF)}, 0x03);
        updateUi();
    }

    private void sendStart() {
        if (targetSpeed < MIN_SPEED) targetSpeed = MIN_SPEED;
        enqueueControl(new byte[]{0x07}, -1);
        updateUi();
    }

    private void sendStop() {
        targetSpeed = 0f;
        targetIncline = 0;
        synchronized (gattQueue) {
            gattQueue.removeIf(op -> !op.isDescriptor);
        }
        enqueueControl(new byte[]{0x08}, -1);
        updateUi();
    }

    private void sendReset() {
        distanceM = 0;
        elapsedSec = 0;
        enqueueControl(new byte[]{0x01}, -1);
        updateUi();
    }
}
