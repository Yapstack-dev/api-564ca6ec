# api-564ca6ec
Store each task with an id, a title, a status that is one of todo, in_progress or done, and a created timestamp. Expose GET /tasks to list all tasks, POST /tasks to create a task with a title and default status todo, and PATCH /tasks/{id} to change a task's status. Reject unknown status values with 
