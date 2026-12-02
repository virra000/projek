#include <jni.h>
#include <cstdlib>
#include <cstring>
#include "node.h"

// Menjalankan Node.js (blocking) di thread pemanggil.
extern "C" JNIEXPORT jint JNICALL
Java_com_byhasstudio_wabotroma_NodeBridge_startNode(JNIEnv *env, jclass, jobjectArray arguments) {
    jsize argc = env->GetArrayLength(arguments);
    size_t total = 0;
    for (jsize i = 0; i < argc; i++) {
        jstring s = (jstring) env->GetObjectArrayElement(arguments, i);
        const char *c = env->GetStringUTFChars(s, nullptr);
        total += strlen(c) + 1;
        env->ReleaseStringUTFChars(s, c);
        env->DeleteLocalRef(s);
    }
    // Node mewajibkan argv berada di memori yang berurutan.
    char *buf = (char *) calloc(total, sizeof(char));
    char **argv = (char **) malloc(sizeof(char *) * argc);
    char *cur = buf;
    for (jsize i = 0; i < argc; i++) {
        jstring s = (jstring) env->GetObjectArrayElement(arguments, i);
        const char *c = env->GetStringUTFChars(s, nullptr);
        strcpy(cur, c);
        argv[i] = cur;
        cur += strlen(c) + 1;
        env->ReleaseStringUTFChars(s, c);
        env->DeleteLocalRef(s);
    }
    return jint(node::Start(argc, argv));
}
