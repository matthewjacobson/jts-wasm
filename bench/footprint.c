// macOS only. Sample the same renderer's resident bytes and physical
// footprint together. No access to the renderer's memory contents.
#include <libproc.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/resource.h>

int main(int argc, char **argv) {
    if (argc != 2) return 2;
    int pid = atoi(argv[1]);
    struct rusage_info_v2 info;
    if (pid <= 0 || proc_pid_rusage(pid, RUSAGE_INFO_V2, (rusage_info_t *)&info)) {
        perror("proc_pid_rusage");
        return 1;
    }
    printf("%llu %llu\n", (unsigned long long)info.ri_resident_size,
            (unsigned long long)info.ri_phys_footprint);
}
