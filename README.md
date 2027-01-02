# EOT

A small programming language made for fun and learning.

## Install (needs Node.js 18+)

    npm install -g https://github.com/G-55EOT/g55eot/archive/refs/heads/main.tar.gz

## Use

    g55eot new main
    g55eot main.eot
    g55eot watch main.eot

See the `examples` folder. Do not run code from people you do not trust.

## New in 0.2.0

    g55eot build main.eot      one single file
    g55eot doc file.eot        documentation from # comments
    g55eot profile file.eot    slow functions
    g55eot challenge           challenge of the week

    show [0, ...list]
    sort_by(list, x => x.age)
    errors = validate(request.form, {"email": "required|email"})
    save_upload(request.files.photo, "photo.png")
    socket "/chat" func(message) { return message }
    autorole "ROLE_ID"
    # in a command: return {"button": "Open", "form": ["name"], "reply": "Hi {name}"}

## New in 0.1.4

    abs floor ceil average clamp round(n, 2)
    capitalize repeat_text lines count index_of
    first last insert flatten chunk zip count_if reduce(list, f, start) any all
    values entries merge delete_key copy days_between weekday
    unless x { }    loop { break }    list[1:3]    1 < x < 10    x++
    g55eot init web|bot, examples, games, build main.eot --check
    g55eot main.eot --port 8080 --time-limit 30 extra words   (read them with args())
    return respond("Nope", 403, {"x-reason": "closed"})
    markdown("# Title")
