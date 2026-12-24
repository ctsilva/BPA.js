# Run from BPA.js with julia --project=../BPA.jl bench/reference.jl
using BPA, Statistics, StaticArrays, Random
root = joinpath(@__DIR__, "..", "..", "BPA.jl")
include(joinpath(root, "src", "synthetic.jl"))
function measure(label, cloud, radius)
    mesh = reconstruct(cloud, radius)
    times = [@elapsed reconstruct(cloud, radius) for _ in 1:7]
    println(label, " ", median(times)*1000, " ms ", mesh.stats)
    if length(ARGS) > 0
        open(joinpath(ARGS[1], label*".bin"), "w") do io
            for t in mesh.triangles, v in t
                write(io, UInt32(v-1))
            end
        end
    end
end
for n in (5000, 100000)
    measure("sphere$n", PointCloud(fibonacci_sphere(n)...), 1.5*sphere_spacing(n))
end
p,f,_ = read_off(joinpath(root, "data/bunny/reconstruction/bun_zipper.off"))
measure("bunny", PointCloud(p,f), [0.002,0.004])
scans = joinpath(root, "data/bunny/data/bunny_scans.txt")
if isfile(scans)
    options = BPA.parse_cli(["-f", scans, "-r", "0.00125"])
    measure("bunny-raw", BPA.load_scans(options), 0.00125)
end
