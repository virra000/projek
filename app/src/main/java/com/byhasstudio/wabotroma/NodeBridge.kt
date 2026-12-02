package com.byhasstudio.wabotroma

object NodeBridge {
    init {
        System.loadLibrary("c++_shared")
        System.loadLibrary("node")
        System.loadLibrary("native-lib")
    }

    /** Blocking: baru kembali kalau Node berhenti. Panggil dari thread sendiri. */
    @JvmStatic
    external fun startNode(args: Array<String>): Int
}
