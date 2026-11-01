export function countTrailingInspectionFails(conclusions) {
    let count = 0;
    for (const conclusion of conclusions) {
        if (conclusion === 'PASS')
            count = 0;
        else if (conclusion === 'FAIL')
            count += 1;
    }
    return count;
}
