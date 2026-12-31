package com.roseonly.lifeos;

import android.content.Context;
import android.os.Build;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Roseonly💐 原生包豪斯差异化分级触感反馈插件：
 * 通过 Android VibrationEffect 波形与振幅分级，提供实体机械仪表般清晰的 5 级触感：
 * - tap: 轻量机械拨片短震（10ms，低幅）
 * - check: 干脆勾选确认短震（18ms，中强幅）
 * - water: 柔和清脆双击水滴震（14ms-停38ms-22ms）
 * - celebrate: 三段律动庆祝震（22ms-42ms-26ms-46ms-52ms，递增振幅）
 * - warn: 短促顿挫提示震（30ms-36ms-30ms）
 */
@CapacitorPlugin(name = "Haptics")
public class HapticsPlugin extends Plugin {

    @PluginMethod
    public void trigger(PluginCall call) {
        String style = call.getString("style", "tap");
        if (style == null) style = "tap";
        boolean ok = playHaptic(getContext(), style);
        JSObject ret = new JSObject();
        ret.put("ok", ok);
        call.resolve(ret);
    }

    public static boolean playHaptic(Context context, String style) {
        if (context == null) return false;
        try {
            Vibrator vibrator = resolveVibrator(context);
            if (vibrator == null || !vibrator.hasVibrator()) return false;

            long[] timings;
            int[] amplitudes;

            switch (style) {
                case "check":
                    timings = new long[]{0, 18};
                    amplitudes = new int[]{0, 170};
                    break;
                case "water":
                    timings = new long[]{0, 14, 38, 22};
                    amplitudes = new int[]{0, 118, 0, 182};
                    break;
                case "celebrate":
                    timings = new long[]{0, 22, 42, 26, 46, 52};
                    amplitudes = new int[]{0, 145, 0, 200, 0, 255};
                    break;
                case "warn":
                    timings = new long[]{0, 28, 36, 28};
                    amplitudes = new int[]{0, 190, 0, 145};
                    break;
                case "tap":
                default:
                    timings = new long[]{0, 10};
                    amplitudes = new int[]{0, 76};
                    break;
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                VibrationEffect effect = vibrator.hasAmplitudeControl()
                        ? VibrationEffect.createWaveform(timings, amplitudes, -1)
                        : VibrationEffect.createWaveform(timings, -1);

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    VibrationAttributes attrs = new VibrationAttributes.Builder()
                            .setUsage(VibrationAttributes.USAGE_TOUCH)
                            .build();
                    vibrator.vibrate(effect, attrs);
                } else {
                    vibrator.vibrate(effect);
                }
            } else {
                //noinspection deprecation
                vibrator.vibrate(timings, -1);
            }
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static Vibrator resolveVibrator(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            VibratorManager vm = (VibratorManager) context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
            return vm != null ? vm.getDefaultVibrator() : null;
        }
        return (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
    }
}
